import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { progress } from '../data/activity'
import { Tracking } from './plants/Tracking'
import type { Plant, Seed } from '../data/types'
import { validatePlants } from '../data/validate'
import { useGarden, useGardenStore } from '../store/useGarden'
import { useCanEdit } from '../shell/Shell'
import { plantLabel } from './plan/plantLabel'
import { ConfirmDelete, PlantEditor } from './plants/PlantEditor'
import { slugId } from './plants/plantId'
import { PhotoThumb, PlantPhotoHeader } from '../photos/PlantPhoto'
import { seedForPlant } from '../photos/photos'

const cap = (s: string) => (s === '' ? s : s[0]!.toUpperCase() + s.slice(1))

function fromSeed(s: Seed, bed: string): Plant {
  return {
    id: '',
    seed: s.id,
    name: s.name,
    variety: s.variety,
    family: s.family,
    height: s.height ?? 'medium',
    tray: null,
    seedsReady: s.status === 'current',
    bed,
    season: 'spring',
  }
}

/** Every plant, with search, bed and family filters, and an editor for the one picked. */
export function Plants() {
  const ready = useGarden((s) => s.planting !== null)
  return ready ? <PlantList /> : <p className="muted">Loading the garden…</p>
}

function PlantList() {
  const store = useGardenStore()
  const data = useGarden((s) => s.static)
  const plants = useGarden((s) => s.plants)
  const seeds = useGarden((s) => s.seeds)
  const year = useGarden((s) => s.planting?.year)
  const [params, setParams] = useSearchParams()
  const packet = seeds.find((s) => s.id === params.get('new'))
  const [filter, setFilter] = useState('All')
  const canEdit = useCanEdit()
  const [query, setQuery] = useState('')
  const [bed, setBed] = useState('')
  const [family, setFamily] = useState('')
  const [selected, setSelected] = useState<string | null>(() => params.get('plant'))
  const [invalidIndex, setInvalidIndex] = useState<number | null>(null)
  const [confirming, setConfirming] = useState(false)
  // A plant being added lives here until Add, so opening the form and backing out leaves no record.
  const [draft, setDraft] = useState<Plant | null>(() => (packet ? fromSeed(packet, data?.beds[0]?.id ?? 'A1') : null))
  const [nameMissing, setNameMissing] = useState(false)

  const bedIds = useMemo(() => data?.beds.map((b) => b.id) ?? [], [data])
  const families = useMemo(() => [...new Set(plants.map((p) => p.family).filter((f) => f !== ''))].sort(), [plants])
  const problems = useMemo(() => validatePlants(plants, bedIds), [plants, bedIds])

  if (!data) return <p className="muted">Loading the garden…</p>

  const q = query.trim().toLowerCase()
  const matches = plants
    .map((plant, index) => ({ plant, index }))
    .filter(({ plant }) => bed === '' || plant.bed === bed)
    .filter(({ plant }) => family === '' || plant.family === family)
    .filter(({ plant }) => q === '' || `${plant.name} ${plant.variety} ${plant.family}`.toLowerCase().includes(q))

  const tabs = ['All', 'Needs attention', 'Planned', 'Sown', 'Sprouted', 'In bed', 'Failed']
  function includes(plant: Plant, tab: string) {
    const status = progress(plant)
    return tab === 'All' || (tab === 'Needs attention' ? !!status.attention : tab === status.stage)
  }
  const shown = matches.filter(({ plant }) => includes(plant, filter))
  const current =
    invalidIndex !== null && plants[invalidIndex]?.id === selected
      ? plants[invalidIndex]
      : plants.find((p) => p.id === selected)
  const active = current ?? shown[0]?.plant
  const linked = active && seedForPlant(active, seeds)
  function choose(id: string | null) {
    setDraft(null)
    setInvalidIndex(null)
    setSelected(id)
    if (params.has('new') || params.has('plant')) setParams({}, { replace: true })
    if (id) document.querySelector('.track-detail')?.scrollTo?.(0, 0)
    if (window.matchMedia?.('(max-width: 1100px)').matches) window.scrollTo(0, 0)
  }
  function update(next: Plant) {
    if (!active) return
    store.editPlants((p) => p.map((x) => (x === active ? next : x)))
    if (next.id !== active.id) {
      setSelected(next.id)
      setInvalidIndex(plants.some((p) => p.id === next.id) ? plants.indexOf(active) : null)
    }
    if (!includes(next, filter)) setFilter('All')
  }
  function repeat() {
    if (!active) return
    setNameMissing(false)
    setSelected(null)
    document.querySelector('.track-detail')?.scrollTo?.(0, 0)
    setDraft({ ...active, seed: linked?.id, id: '', activity: undefined, notes: undefined, tray: null })
  }
  const taken = () => new Set(plants.map((p) => p.id))

  function startNew() {
    setSelected(null)
    setNameMissing(false)
    document.querySelector('.track-detail')?.scrollTo?.(0, 0)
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
    store.editPlants((p) => [...p, plant])
    setFilter('All')
    choose(plant.id)
  }

  function duplicate() {
    if (selected === null || !current) return
    const selectedIndex = plants.indexOf(current)
    const copy = {
      ...current,
      seed: linked?.id,
      activity: undefined,
      id: slugId(current.name, current.variety, taken()),
    }
    store.editPlants((p) => [...p.slice(0, selectedIndex + 1), copy, ...p.slice(selectedIndex + 1)])
    choose(copy.id)
  }

  function remove() {
    if (selected === null) return
    const at = current ? plants.indexOf(current) : -1
    store.editPlants((p) => p.filter((_, i) => i !== at))
    setConfirming(false)
    setSelected(null)
  }

  return (
    <div className={`plants-layout editing tracker${current || draft ? ' focused' : ''}`}>
      <section className="card pad" aria-label="Plant list">
        <div className="card-head">
          <div>
            <h2>{year} plantings</h2>
            <span className="muted small">
              {plants.length} plantings across {new Set(plants.map((p) => p.bed)).size} beds
            </span>
          </div>
          <button className="button primary" disabled={!canEdit} onClick={startNew}>
            Add plant
          </button>
        </div>
        <div className="plant-toolbar">
          <label className="field search">
            <span className="visually-hidden">Search plants</span>
            <input
              type="search"
              placeholder="Search plants"
              value={query}
              onChange={(e) => {
                choose(null)
                setQuery(e.target.value)
              }}
            />
          </label>
          <label className="field">
            Bed
            <select
              value={bed}
              onChange={(e) => {
                choose(null)
                setBed(e.target.value)
              }}
            >
              <option value="">All beds</option>
              {bedIds.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Family
            <select
              value={family}
              onChange={(e) => {
                choose(null)
                setFamily(e.target.value)
              }}
            >
              <option value="">All families</option>
              {families.map((f) => (
                <option key={f} value={f}>
                  {cap(f)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="segmented track-filters" aria-label="Progress">
          {tabs.map((tab, j) => {
            const count = matches.filter((x) => includes(x.plant, tab)).length
            if (tab === 'Failed' && !count && filter !== tab) return null
            return (
              <button
                key={tab}
                className={j > 1 ? 'wide-only' : ''}
                aria-pressed={filter === tab}
                onClick={() => {
                  choose(null)
                  setFilter(tab)
                }}
              >
                {tab} <span className="seeds-count">{count}</span>
              </button>
            )
          })}
          <select
            className="input"
            aria-label="Growth stage"
            value={tabs.indexOf(filter) > 1 ? filter : ''}
            onChange={(e) => {
              choose(null)
              setFilter(e.target.value || 'All')
            }}
          >
            <option value="">Stage</option>
            {tabs.slice(2).map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </div>
        <table className="plant-table">
          <caption className="visually-hidden">Plants</caption>
          <thead>
            <tr>
              <th>Variety</th>
              <th>Location</th>
              <th>Progress</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ plant, index }) => {
              const seed = seedForPlant(plant, seeds)
              const { stage, summary, attention } = progress(plant)
              return (
                <tr
                  key={index}
                  className={plant === active && !draft ? 'current' : ''}
                  onClick={(e) => {
                    if (!(e.target as HTMLElement).closest('button,.photo-thumb')) choose(plant.id)
                  }}
                >
                  <th scope="row" className="plant-cell">
                    <PhotoThumb seed={seed} plant={plant} title={plantLabel(plant)} shape="square" />
                    <button
                      className="row-button"
                      aria-label={plantLabel(plant)}
                      aria-pressed={plant === active}
                      onClick={() => choose(plant.id)}
                    >
                      {plant.variety || plant.name}
                      <small>{plant.variety ? plant.name : plant.family}</small>
                    </button>
                  </th>
                  <td>
                    Bed {plant.bed}
                    <small>{plant.tray ? 'Tray ' + plant.tray : cap(plant.season)}</small>
                  </td>
                  <td>
                    <span className={'stage-chip stage-' + (stage === 'In bed' ? 'sprouted' : stage.toLowerCase())}>
                      {stage}
                    </span>
                    <small>{filter === 'Needs attention' ? attention : summary}</small>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {shown.length === 0 && <p className="muted">No plants match.</p>}
        <p className="muted small">
          {shown.length} of {plants.length} plants
        </p>
      </section>
      <div className="track-detail">
        <button className="link-button track-back" onClick={() => choose(null)}>
          ← Back to list
        </button>
        {draft && (
          <>
            <label className="card pad field">
              Seed packet
              <select
                value={draft.seed ?? ''}
                disabled={!canEdit}
                onChange={(e) => {
                  const seed = seeds.find((x) => x.id === e.target.value)
                  setDraft(
                    seed ? { ...fromSeed(seed, draft.bed), season: draft.season } : { ...draft, seed: undefined },
                  )
                }}
              >
                <option value="">No packet</option>
                {seeds.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} {s.variety} · {s.id}
                  </option>
                ))}
              </select>
            </label>
            <PlantEditor
              plant={draft}
              bedIds={bedIds}
              problems={[]}
              disabled={!canEdit}
              onChange={setDraft}
              onDuplicate={() => {}}
              onDelete={() => {}}
              isNew={{ nameMissing, onAdd: addDraft, onCancel: () => choose(null) }}
            />
          </>
        )}
        {!draft && active && (
          <section className="card pad track-card">
            <PlantPhotoHeader plant={active} title={plantLabel(active)} />
            <h2>{plantLabel(active)}</h2>
            <Tracking
              key={active.id}
              plant={active}
              seed={linked}
              disabled={!canEdit}
              change={update}
              repeat={repeat}
            />
            {!current && (
              <button className="button" onClick={() => choose(active.id)}>
                Edit planting
              </button>
            )}
          </section>
        )}
        {!draft && current && (
          <PlantEditor
            plant={current}
            bedIds={bedIds}
            problems={problems}
            disabled={!canEdit}
            onChange={update}
            onDuplicate={duplicate}
            onDelete={() => setConfirming(true)}
          />
        )}
      </div>
      {confirming && current && (
        <ConfirmDelete label={plantLabel(current)} onCancel={() => setConfirming(false)} onConfirm={remove} />
      )}
    </div>
  )
}
