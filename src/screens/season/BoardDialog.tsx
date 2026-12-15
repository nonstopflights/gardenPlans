import { useEffect, useRef, useState } from 'react'
import { Check, Heart, Plus, X } from 'lucide-react'
import { SEASONS, type SeasonCrop, type Seed } from '../../data/types'
import { normalize, photoUrl } from '../../photos/photos'
import { useSeedPhoto } from '../../photos/PlantPhoto'
import { cellName, entryKey, type Board, type Cell, type Source } from './board'

function Thumbnail({ seed }: { seed?: string }) {
  const { photo } = useSeedPhoto(seed)
  return photo ? <img loading="lazy" src={photoUrl(photo)} alt="" /> : null
}

export function BoardDialog({ cell, board, inventory, seeds, close, change, fillYear }: {
  cell: Cell | Source
  board: Board
  inventory: SeasonCrop[]
  seeds: Seed[]
  close: () => void
  fillYear: (entry: SeasonCrop) => void
  change: (entry: SeasonCrop, from?: Source, to?: Cell) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [wholeYear, setWholeYear] = useState(false)
  const [filter, setFilter] = useState('All')
  const [query, setQuery] = useState('')
  const [target, setTarget] = useState('')
  const source = 'entry' in cell ? cell : undefined
  const inBed = (item: SeasonCrop, season = cell.season) =>
    board[cell.bed][season].some(e => entryKey(e) === entryKey(item))
  const complete = (item: SeasonCrop) => SEASONS.every(s => inBed(item, s))
  const choices = inventory.filter(item => {
    const seed = seeds.find(s => s.id === item.seed)
    const status = seed?.status === 'want' ? 'Want' : 'Have'
    return (filter === 'All' || filter === status) && normalize(item.label + ' ' + (seed?.family ?? '')).includes(normalize(query))
  })
  const destinations = Object.keys(board).flatMap(bed => SEASONS.map(season => ({ bed, season })))
  const destination = destinations.find(d => cellName(d) === target)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])

  return (
    <dialog ref={dialog} className="card pad board-dialog" aria-labelledby="board-title" onCancel={close}
      onClick={e => { if (e.target === dialog.current) close() }}>
      <div className="card-head">
        <h2 id="board-title">{source ? inventory.find(i => entryKey(i) === entryKey(source.entry))?.label ?? source.entry.label : 'Add to ' + cellName(cell)}</h2>
        <button className="button" onClick={close} aria-label="Close"><X size={18}/></button>
      </div>
      {source ? <>
        <button className="button" disabled={complete(source.entry)} onClick={() => fillYear(source.entry)}>
          {complete(source.entry) ? 'Already in ' : 'Keep in '}{cell.bed} from spring through fall
        </button>
        <label className="field">Move from {cellName(cell)} to
          <select className="input" value={target} onChange={e => setTarget(e.target.value)}>
            <option value="">Choose a bed and season</option>
            {destinations.map(d => <option key={cellName(d)} value={cellName(d)}
              disabled={board[d.bed][d.season].some(e => entryKey(e) === entryKey(source.entry))}>
              {cellName(d)}
            </option>)}
          </select>
        </label>
        <div className="board-actions">
          <button className="button" onClick={() => change(source.entry, source)}>Remove from {cellName(cell)}</button>
          <button className="button" disabled={!destination} onClick={() => change(source.entry, source, destination)}>Move</button>
        </div>
      </> : <>
        <label className="check"><input type="checkbox" checked={wholeYear} onChange={e => setWholeYear(e.target.checked)}/>
          Keep in {cell.bed} from spring through fall
        </label>
        <input className="input" type="search" aria-label="Find seeds or plants" placeholder="Find seeds or plants"
          value={query} onChange={e => setQuery(e.target.value)} />
        <div className="segmented">
          {['All', 'Have', 'Want'].map(f => <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>{f}</button>)}
        </div>
        <div className="board-choices">
          {choices.map(item => {
            const seed = seeds.find(s => s.id === item.seed)
            const placed = wholeYear ? complete(item) : inBed(item)
            return <button key={entryKey(item)} className="button" disabled={placed} onClick={() => wholeYear ? fillYear(item) : change(item, undefined, cell)}>
              <Thumbnail seed={item.seed} />
              <span>{item.label}</span>
              {seed?.status === 'want' && <Heart size={15} aria-label="Want" />}
              {placed ? <Check size={18} aria-label="Already placed" /> : <Plus size={18}/>}
            </button>
          })}
          {!choices.length && <p className="muted">No matching seeds or plants.</p>}
        </div>
      </>}
    </dialog>
  )
}
