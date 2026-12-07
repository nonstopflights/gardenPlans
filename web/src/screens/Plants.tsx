import { useMemo, useState } from 'react'
import type { Plant } from '../data/types'
import { validatePlants } from '../data/validate'
import { useGarden, useGardenStore } from '../store/useGarden'
import { useCanEdit } from '../shell/Shell'
import { plantLabel } from './plan/plantLabel'
import { ConfirmDelete, PlantEditor } from './plants/PlantEditor'
import { slugId } from './plants/plantId'
import { PhotoThumb, StageChip } from '../photos/PlantPhoto'
import { seedForPlant, stageOf } from '../photos/photos'

const cap = (s: string) => (s === '' ? s : s[0]!.toUpperCase() + s.slice(1))

/** Every plant, with search, bed and family filters, and an editor for the one picked. */
export function Plants() {
  const store = useGardenStore()
  const data = useGarden(s => s.static)
  const plants = useGarden(s => s.plants)
  const trays = useGarden(s => s.trays)
  const canEdit = useCanEdit()
  const [query, setQuery] = useState('')
  const [bed, setBed] = useState('')
  const [family, setFamily] = useState('')
  const [selected, setSelected] = useState<number | null>(null)
  const [confirming, setConfirming] = useState(false)
  // A plant being added lives here until Add, so opening the form and backing out leaves no record.
  const [draft, setDraft] = useState<Plant | null>(null)
  const [nameMissing, setNameMissing] = useState(false)

  const bedIds = useMemo(() => data?.beds.map(b => b.id) ?? [], [data])
  const families = useMemo(() => [...new Set(plants.map(p => p.family).filter(f => f !== ''))].sort(), [plants])
  const problems = useMemo(() => validatePlants(plants, bedIds), [plants, bedIds])

  if (!data) return <p className="muted">Loading the garden…</p>

  const q = query.trim().toLowerCase()
  const shown = plants
    .map((plant, index) => ({ plant, index }))
    .filter(({ plant }) => bed === '' || plant.bed === bed)
    .filter(({ plant }) => family === '' || plant.family === family)
    .filter(({ plant }) => q === '' || `${plant.name} ${plant.variety} ${plant.family}`.toLowerCase().includes(q))

  const current = selected !== null ? plants[selected] : undefined
  const taken = () => new Set(plants.map(p => p.id))

  function startNew() {
    setSelected(null)
    setNameMissing(false)
    setDraft({
      id: '',
      name: '',
      variety: '',
      family: family,
      tray: 1,
      height: 'medium',
      seedsReady: false,
      bed: bed || bedIds[0] || 'A1',
      season: 'spring',
    })
  }

  function addDraft() {
    if (!draft) return
    const name = draft.name.trim()
    if (name === '') {
      setNameMissing(true)
      return
    }
    const plant = { ...draft, name, id: slugId(name, draft.variety, taken()) }
    store.editPlants(p => [...p, plant])
    setDraft(null)
    setSelected(plants.length)
  }

  function duplicate() {
    if (selected === null || !current) return
    const copy = { ...current, id: slugId(current.name, current.variety, taken()) }
    store.editPlants(p => [...p.slice(0, selected + 1), copy, ...p.slice(selected + 1)])
    setSelected(selected + 1)
  }

  function remove() {
    if (selected === null) return
    const at = selected
    store.editPlants(p => p.filter((_, i) => i !== at))
    setConfirming(false)
    setSelected(null)
  }

  return (
    <div className={`plants-layout${current || draft ? ' editing' : ''}`}>
      <section className="card pad" aria-label="Plant list">
        <div className="plant-toolbar">
          <label className="field search">
            <span className="visually-hidden">Search plants</span>
            <input
              type="search"
              placeholder="Search plants"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </label>
          <label className="field">
            Bed
            <select value={bed} onChange={e => setBed(e.target.value)}>
              <option value="">All beds</option>
              {bedIds.map(id => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Family
            <select value={family} onChange={e => setFamily(e.target.value)}>
              <option value="">All families</option>
              {families.map(f => (
                <option key={f} value={f}>
                  {cap(f)}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="button primary" disabled={!canEdit} onClick={startNew}>
            Add plant
          </button>
        </div>
        <table className="plant-table">
          <caption className="visually-hidden">Plants</caption>
          <thead>
            <tr>
              <th scope="col">Plant</th>
              <th scope="col" className="opt">
                Family
              </th>
              <th scope="col">Bed</th>
              <th scope="col">Season</th>
              <th scope="col" className="opt">
                Tray
              </th>
              <th scope="col" className="opt">
                Height
              </th>
              <th scope="col">Seeds</th>
              <th scope="col">Stage</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ plant, index }) => (
              <tr key={index} className={index === selected ? 'current' : undefined}>
                <th scope="row" className="plant-cell">
                  <PhotoThumb
                    seed={seedForPlant(plant, data.seeds)}
                    plant={{ ...plant, seed: plant.seed ?? seedForPlant(plant, data.seeds)?.id }}
                    title={plantLabel(plant) || plant.id}
                  />
                  <button
                    type="button"
                    className="row-button"
                    aria-pressed={index === selected}
                    onClick={() => {
                      setDraft(null)
                      setSelected(index)
                    }}
                  >
                    {plantLabel(plant) || plant.id}
                  </button>
                </th>
                <td className="opt">{cap(plant.family)}</td>
                <td>
                  <span className="tag">{plant.bed}</span>
                </td>
                <td>{cap(plant.season)}</td>
                <td className="opt num">{plant.tray ?? ''}</td>
                <td className="opt">{plant.height ? cap(plant.height) : ''}</td>
                <td>{plant.seedsReady ? 'Ready' : <span className="muted">Not yet</span>}</td>
                <td>
                  <StageChip {...stageOf(plant.seed ?? seedForPlant(plant, data.seeds)?.id, trays)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <p className="muted">No plants match.</p>}
        <p className="muted small">
          {shown.length} of {plants.length} plants
        </p>
      </section>
      {draft && (
        <PlantEditor
          plant={draft}
          bedIds={bedIds}
          problems={[]}
          disabled={!canEdit}
          onChange={setDraft}
          onDuplicate={() => {}}
          onDelete={() => {}}
          isNew={{ nameMissing, onAdd: addDraft, onCancel: () => setDraft(null) }}
        />
      )}
      {!draft && current && (
        <PlantEditor
          plant={current}
          bedIds={bedIds}
          problems={problems}
          disabled={!canEdit}
          onChange={next => store.editPlants(p => p.map((x, i) => (i === selected ? next : x)))}
          onDuplicate={duplicate}
          onDelete={() => setConfirming(true)}
        />
      )}
      {confirming && current && (
        <ConfirmDelete label={plantLabel(current)} onCancel={() => setConfirming(false)} onConfirm={remove} />
      )}
    </div>
  )
}
