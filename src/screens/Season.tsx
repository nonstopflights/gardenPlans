import { useEffect, useMemo, useState } from 'react'
import { Heart, Plus, Undo2 } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { SEASONS, type Season as SeasonName, type SeasonCrop } from '../data/types'
import { PLAN_YEAR } from '../store/garden'
import { useGarden, useGardenStore } from '../store/useGarden'
import { useCanEdit } from '../shell/Shell'
import { ramp } from '../sun/ramp'
import { seedLabel } from '../sun/suggest'
import { formatHours } from './plan/month'
import { SlotEditor } from './season/SlotEditor'
import { PhotoThumb } from '../photos/PlantPhoto'
import { allSeason, cellName, changeBoard, entryKey, inventory, readBoard, type Cell, type Source } from './season/board'
import { BoardDialog } from './season/BoardDialog'

const TITLE: Record<SeasonName, string> = { spring: 'Spring', summer: 'Summer', fall: 'Fall' }

export function Season() {
  const store = useGardenStore()
  const data = useGarden(s => s.static)
  const planting = useGarden(s => s.planting)
  const seeds = useGarden(s => s.seeds)
  const plants = useGarden(s => s.plants)
  const canUndo = useGarden(s => s.canUndo)
  const canEdit = useCanEdit()
  const [params] = useSearchParams()
  const focusBed = params.get('bed')
  const focusSeason = params.get('season')
  const [text, setText] = useState(!!focusBed && !!focusSeason)
  const [dialog, setDialog] = useState<Cell | Source | null>(null)
  const [drag, setDrag] = useState<Source | null>(null)
  const [over, setOver] = useState('')
  const [message, setMessage] = useState('')
  const board = useMemo(() => planting ? readBoard(planting, seeds) : {}, [planting, seeds])
  const items = useMemo(() => inventory(seeds, plants), [seeds, plants])
  const ready = data !== null && planting !== null

  useEffect(() => {
    if (!ready || !focusBed || !focusSeason || !text) return
    const el = document.getElementById(`slot-${focusBed}-${focusSeason}-crop`)
    if (el instanceof HTMLInputElement) {
      el.scrollIntoView?.({ block: 'center' })
      el.focus()
    }
  }, [ready, focusBed, focusSeason, text])

  if (!data || !planting) return <p className="muted">Loading the garden…</p>

  function libraryEntry(entry: SeasonCrop) {
    return items.find(item => entryKey(item) === entryKey(entry)) ?? entry
  }

  function change(entry: SeasonCrop, from?: Source, to?: Cell) {
    if (!canEdit || !planting) return
    const next = changeBoard(planting, board, libraryEntry(entry), from, to)
    if (next !== planting) {
      store.editPlanting(() => next)
      setMessage(to ? `${entry.label} ${from ? 'moved' : 'added'} to ${cellName(to)}` : `${entry.label} removed`)
    } else setMessage('No change. Check the current assignments.')
    setDialog(null)
  }

  function fillYear(entry: SeasonCrop) {
    if (!dialog || !canEdit || !planting) return
    const next = allSeason(planting, board, dialog.bed, libraryEntry(entry))
    if (next !== planting) store.editPlanting(() => next)
    setMessage(entry.label + ' in ' + dialog.bed + ' from spring through fall')
    setDialog(null)
  }

  return (
    <section className="card pad season" aria-label="Season plan">
      <div className="card-head">
        <h2>{PLAN_YEAR} plan</h2>
        <div className="board-actions">
          <button className="button" disabled={!canEdit || !canUndo} onClick={() => { store.undo(); setMessage('Change undone') }}>
            <Undo2 size={16}/> Undo
          </button>
          <button className="button" onClick={() => { setText(!text); setMessage('') }}>{text ? 'Show board' : 'Edit text'}</button>
        </div>
      </div>
      <p className="muted small">{text ? 'Changes save on their own. Tick “Empty this season” to leave a bed unplanted.'
        : 'Drag a crop or tap its name to move it or keep it from spring through fall. Use + to add seeds or plants. A heart marks a wish list variety.'}</p>
      <span className="visually-hidden" role="status">{message}</span>
      <table className="season-table">
        <caption className="visually-hidden">Season plan {PLAN_YEAR}</caption>
        <thead>
          <tr>
            <th scope="col">Bed</th>
            {SEASONS.map(s => <th scope="col" key={s}>{TITLE[s]}</th>)}
          </tr>
        </thead>
        <tbody>
          {data.beds.map(bed => {
            const plan = planting.beds.find(b => b.id === bed.id)
            const june = data.monthly[bed.id]?.['6'] ?? 0
            return (
              <tr key={bed.id} className={bed.id === focusBed ? 'current' : undefined}>
                <th scope="row">
                  <span className="bed-chip" style={{ background: ramp(june).fill, color: ramp(june).ink }}>{bed.id}</span>
                  <span className="season-meta">{plan?.height ?? 'no plan'} · {formatHours(june)} h in June</span>
                </th>
                {SEASONS.map(season => {
                  const cell = { bed: bed.id, season }
                  const name = cellName(cell)
                  const entries = board[bed.id]?.[season] ?? []
                  const disabled = !canEdit || !plan
                  const accepts = drag && !disabled && !entries.some(e => entryKey(e) === entryKey(drag.entry))
                  return (
                    <td key={season} data-season={TITLE[season]} className={over === name ? 'board-over' : undefined}
                      onDragOver={e => {
                        if (!accepts) return
                        e.preventDefault()
                        e.dataTransfer.dropEffect = 'move'
                        setOver(name)
                      }}
                      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver('') }}
                      onDrop={e => {
                        e.preventDefault()
                        if (accepts && drag) change(drag.entry, drag, cell)
                        setDrag(null)
                        setOver('')
                      }}>
                      {text ? <SlotEditor
                        bed={bed.id}
                        season={season}
                        slot={plan?.[season]}
                        disabled={disabled}
                        onChange={slot => store.editPlanting(p => ({
                          ...p, beds: p.beds.map(b => b.id === bed.id ? { ...b, [season]: slot } : b),
                        }))}
                      /> : <>
                        <div className="slot-thumbs board-entries">
                          {entries.map((entry, index) => {
                            const seed = seeds.find(s => s.id === entry.seed)
                            const plant = plants.find(p => entry.plant ? p.id === entry.plant : entry.seed && p.seed === entry.seed)
                            const title = seed ? seedLabel(seed) : entry.label
                            const source = { ...cell, entry, index }
                            return <div key={index + entryKey(entry)} className="board-entry" draggable={!disabled}
                              onDragStart={e => {
                                e.dataTransfer.setData('text/plain', title)
                                e.dataTransfer.effectAllowed = 'move'
                                setDrag(source)
                              }}
                              onDragEnd={() => { setDrag(null); setOver('') }}>
                              {(seed || plant) && <PhotoThumb seed={seed} plant={plant} title={title} size={32} shape="square" />}
                              <button disabled={disabled} aria-label={`Manage ${title} in ${name}`} onClick={() => setDialog(source)}>
                                {title}
                                {seed?.status === 'want' && <Heart size={14} aria-label="Want" />}
                              </button>
                            </div>
                          })}
                          {!entries.length && <span className="muted small">{plan && 'resting' in plan[season] ? 'Resting' : 'No crops'}</span>}
                          <button className="button board-add" disabled={disabled} aria-label={'Add to ' + name} onClick={() => setDialog(cell)}>
                            <Plus size={17}/>
                          </button>
                        </div>
                        {plan?.[season].note && <span className="season-meta">{plan[season].note}</span>}
                      </>}
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
      {dialog && canEdit && board[dialog.bed] && <BoardDialog cell={dialog} board={board} inventory={items}
        seeds={seeds} close={() => setDialog(null)} change={change} fillYear={fillYear}/>}
    </section>
  )
}
