import { useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { useSearchParams } from 'react-router'
import type { CellState, Seed, Tray, TrayCell } from '../data/types'
import { useGarden, useGardenStore } from '../store/useGarden'
import { useCanEdit } from '../shell/Shell'
import { ConfirmDelete } from './plants/PlantEditor'
import { slugId } from './plants/plantId'
import {
  daysBetween,
  germination,
  nextState,
  seedLabel,
  today,
  upPercentText,
  withChanges,
  yearTotals,
} from './trays/germination'

type Mode = 'sow' | 'check' | 'clear'

const MODES: { id: Mode; name: string; hint: string }[] = [
  { id: 'sow', name: 'Sow', hint: 'Drag across cells to sow the chosen seed.' },
  { id: 'check', name: 'Check', hint: 'Tap a cell to mark it up, then failed. Drag to mark a row.' },
  { id: 'clear', name: 'Clear', hint: 'Drag across cells to empty them.' },
]

const SIZES: [number, number][] = [
  [6, 12],
  [5, 10],
  [8, 16],
  [6, 6],
]

/** Variety colours, in the order seeds first appear in a tray. */
const PALETTE = ['#2E8B57', '#C2571A', '#3A6FB0', '#A23E8C', '#B8860B', '#1C8C8C', '#7A5BC2', '#8C5A2E', '#C23B4E', '#5A7A1E']

const STATE_NAME: Record<CellState, string> = { sown: 'sown', up: 'up', failed: 'failed' }

const PHONE = '(max-width: 767px)'

/** True on a phone-width screen; false where matchMedia is missing (tests). */
function usePhone() {
  return useSyncExternalStore(
    notify => {
      const mq = window.matchMedia?.(PHONE)
      mq?.addEventListener('change', notify)
      return () => mq?.removeEventListener('change', notify)
    },
    () => window.matchMedia?.(PHONE).matches ?? false,
  )
}

/** Seed trays: sow cells by dragging, then check what came up. */
export function Trays() {
  const store = useGardenStore()
  const trays = useGarden(s => s.trays)
  const seeds = useGarden(s => s.seeds)
  const onServer = useGarden(s => s.traysOnServer)
  const loaded = useGarden(s => s.static !== null)
  const canEdit = useCanEdit() && onServer
  const [params, setParams] = useSearchParams()
  const [confirming, setConfirming] = useState(false)

  if (!loaded) return <p className="muted">Loading the garden…</p>

  const index = Math.max(0, trays.findIndex(t => t.id === params.get('tray')))
  const tray = trays[index]

  function pick(id: string) {
    setParams(p => {
      p.set('tray', id)
      return p
    }, { replace: true })
  }

  function add() {
    const n = trays.length + 1
    const name = `Tray ${n}`
    const id = slugId(name, '', new Set(trays.map(t => t.id)))
    store.editTrays(t => [...t, { id, name, sown: today(), rows: 6, cols: 12, cells: [] }])
    pick(id)
  }

  function remove() {
    if (!tray) return
    const id = tray.id
    store.editTrays(t => t.filter(x => x.id !== id))
    setConfirming(false)
    const next = trays.find(t => t.id !== id)
    setParams(p => {
      if (next) p.set('tray', next.id)
      else p.delete('tray')
      return p
    }, { replace: true })
  }

  return (
    <>
      {!onServer && (
        <p className="banner tray-banner" role="status" aria-label="Trays read-only">
          Trays are read-only until the server has the tray tables. Apply <code>db/003_trays.sql</code> to the database.
        </p>
      )}
      <div className="tray-toolbar" role="toolbar" aria-label="Trays">
        {trays.map(t => (
          <button
            key={t.id}
            type="button"
            className="tray-chip"
            aria-pressed={t.id === tray?.id}
            onClick={() => pick(t.id)}
          >
            {t.name}
            <span className="tray-chip-count">{t.cells.length}</span>
          </button>
        ))}
        {/* With no trays the empty state's Start a tray is the one way in. */}
        {trays.length > 0 && (
          <button type="button" className="button" onClick={add} disabled={!canEdit}>
            New tray
          </button>
        )}
      </div>
      {tray ? (
        <TrayBoard
          key={tray.id}
          tray={tray}
          index={index}
          trays={trays}
          seeds={seeds}
          canEdit={canEdit}
          onDelete={() => setConfirming(true)}
        />
      ) : (
        <section className="card pad tray-empty">
          <h2>No seed trays yet</h2>
          <p className="muted">
            Start a tray when you sow indoors. Paint the cells with each variety, then check them as they come up to see
            which seeds germinate well.
          </p>
          <button type="button" className="button primary" onClick={add} disabled={!canEdit}>
            Start a tray
          </button>
        </section>
      )}
      {confirming && tray && <ConfirmDelete label={tray.name} onCancel={() => setConfirming(false)} onConfirm={remove} />}
    </>
  )
}

interface BoardProps {
  tray: Tray
  index: number
  trays: Tray[]
  seeds: Seed[]
  canEdit: boolean
  onDelete: () => void
}

function TrayBoard({ tray, index, trays, seeds, canEdit, onDelete }: BoardProps) {
  const store = useGardenStore()
  const [mode, setMode] = useState<Mode>('sow')
  const current = useMemo(() => seeds.filter(s => s.status === 'current'), [seeds])
  const [seed, setSeed] = useState(() => tray.cells[tray.cells.length - 1]?.seed ?? current[0]?.id ?? '')
  const [stroke, setStroke] = useState<Map<number, TrayCell | null> | null>(null)
  const grid = useRef<HTMLDivElement>(null)
  // A phone held upright shows the tray turned a quarter, so its cells are about twice as big.
  const tall = usePhone()
  const shownRows = tall ? tray.cols : tray.rows
  const shownCols = tall ? tray.rows : tray.cols
  const cellOf = (row: number, col: number) => (tall ? col * tray.cols + row : row * tray.cols + col)
  const drag = useRef<{ check: CellState | null; last: number; changes: Map<number, TrayCell | null> } | null>(null)

  const edit = (fn: (t: Tray) => Tray) => store.editTrays(all => all.map((t, i) => (i === index ? fn(t) : t)))

  const cells = stroke ? withChanges(tray.cells, stroke) : tray.cells
  const byCell = new Map(cells.map(c => [c.cell, c]))
  const counts = germination(cells)
  const colours = new Map(counts.map((r, i) => [r.seed, PALETTE[i % PALETTE.length]!]))
  const sownCells = cells.length
  const up = cells.filter(c => c.state === 'up').length
  const failed = cells.filter(c => c.state === 'failed').length
  const day = daysBetween(tray.sown, today())
  const year = tray.sown.slice(0, 4)
  const totals = yearTotals(
    trays.map((t, i) => (i === index ? { ...t, cells } : t)),
    year,
  )
  const inLibrary = new Set(current.map(s => s.id))
  const extraSeeds = counts.map(r => r.seed).filter(id => !inLibrary.has(id))

  /** What one cell becomes under the current stroke, or undefined for no change. */
  function change(cell: number): TrayCell | null | undefined {
    const had = tray.cells.find(c => c.cell === cell)
    if (mode === 'sow') {
      if (seed === '') return undefined
      if (had?.seed === seed) return undefined
      return { cell, seed, state: 'sown' }
    }
    if (mode === 'clear') return had ? null : undefined
    if (!had || !drag.current?.check) return undefined
    return had.state === drag.current.check ? undefined : { ...had, state: drag.current.check }
  }

  function touch(cell: number) {
    const d = drag.current
    if (!d || cell === d.last) return
    d.last = cell
    const next = change(cell)
    if (next === undefined) return
    d.changes.set(cell, next)
    setStroke(new Map(d.changes))
  }

  /** One stroke is one edit, so one undo step. */
  function commit() {
    const d = drag.current
    drag.current = null
    setStroke(null)
    if (d && d.changes.size > 0) edit(t => ({ ...t, cells: withChanges(t.cells, d.changes) }))
  }

  function cellAt(x: number, y: number, target: EventTarget | null): number | null {
    const box = grid.current?.getBoundingClientRect()
    if (box && box.width > 0) {
      const col = Math.floor(((x - box.left) / box.width) * shownCols)
      const row = Math.floor(((y - box.top) / box.height) * shownRows)
      if (col < 0 || row < 0 || col >= shownCols || row >= shownRows) return null
      return cellOf(row, col)
    }
    // No layout (tests): use the element under the pointer.
    const el = target instanceof HTMLElement ? target.closest<HTMLElement>('[data-cell]') : null
    return el ? Number(el.dataset.cell) : null
  }

  function onDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (!canEdit || e.button > 0) return
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-cell]')
    if (!el) return
    e.preventDefault()
    const cell = Number(el.dataset.cell)
    const had = tray.cells.find(c => c.cell === cell)
    drag.current = { check: mode === 'check' && had ? nextState(had.state) : null, last: -1, changes: new Map() }
    grid.current?.setPointerCapture?.(e.pointerId)
    touch(cell)
  }

  function onMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!drag.current) return
    const cell = cellAt(e.clientX, e.clientY, e.target)
    if (cell !== null) touch(cell)
  }

  /** A stroke the browser took over (a scroll) is dropped, not saved. */
  function cancel() {
    drag.current = null
    setStroke(null)
  }

  /** Keyboard: Enter or Space on a cell applies the mode to that one cell. */
  function onKeyCell(cell: number) {
    if (!canEdit) return
    const had = tray.cells.find(c => c.cell === cell)
    drag.current = { check: mode === 'check' && had ? nextState(had.state) : null, last: -1, changes: new Map() }
    const next = change(cell)
    drag.current = null
    if (next !== undefined) edit(t => ({ ...t, cells: withChanges(t.cells, new Map([[cell, next]])) }))
  }

  function resize(value: string) {
    const [rows, cols] = value.split('x').map(Number) as [number, number]
    edit(t => ({ ...t, rows, cols }))
  }

  const sizeValue = `${tray.rows}x${tray.cols}`
  const sizes = SIZES.some(([r, c]) => `${r}x${c}` === sizeValue) ? SIZES : [[tray.rows, tray.cols] as [number, number], ...SIZES]

  return (
    <div className="tray-layout">
      <section className="card pad tray-board" aria-label={tray.name}>
        <div className="tray-head">
          <label className="field tray-name">
            Name
            <input
              value={tray.name}
              disabled={!canEdit}
              aria-invalid={tray.name.trim() === ''}
              onChange={e => {
                const name = e.target.value
                edit(t => ({ ...t, name }))
              }}
            />
          </label>
          <label className="field">
            Sown
            <input
              type="date"
              value={tray.sown}
              disabled={!canEdit}
              onChange={e => {
                const sown = e.target.value
                if (sown !== '') edit(t => ({ ...t, sown }))
              }}
            />
          </label>
          <label className="field">
            Size
            <select value={sizeValue} disabled={!canEdit || tray.cells.length > 0} onChange={e => resize(e.target.value)}>
              {sizes.map(([r, c]) => (
                <option key={`${r}x${c}`} value={`${r}x${c}`}>
                  {r} × {c}
                </option>
              ))}
            </select>
          </label>
        </div>

        <p className="tray-day">
          <strong>{day < 0 ? `Sows in ${-day} days` : day === 0 ? 'Sown today' : `Day ${day}`}</strong>
          <span className="muted">
            {' · '}
            {sownCells} of {tray.rows * tray.cols} cells sown · {up} up
          </span>
        </p>

        <div className="tray-controls">
          <div className="segmented" role="group" aria-label="Mode">
            {MODES.map(m => (
              <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => setMode(m.id)} disabled={!canEdit}>
                {m.name}
              </button>
            ))}
          </div>
          {mode === 'sow' && (
            <label className="field tray-seed">
              <span className="visually-hidden">Seed</span>
              <select aria-label="Seed" value={seed} onChange={e => setSeed(e.target.value)} disabled={!canEdit}>
                {current.length === 0 && <option value="">No seeds in the library</option>}
                {extraSeeds.map(id => (
                  <option key={id} value={id}>
                    {seedLabel(id, seeds)}
                  </option>
                ))}
                {current.map(s => (
                  <option key={s.id} value={s.id}>
                    {seedLabel(s.id, seeds)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <p className="small muted tray-hint">{canEdit ? MODES.find(m => m.id === mode)!.hint : 'Read-only.'}</p>

        <div
          ref={grid}
          className="tray-grid"
          data-mode={mode}
          data-editable={canEdit}
          style={{ '--cols': shownCols } as CSSProperties}
          role="grid"
          aria-label={`${tray.name} cells`}
          aria-rowcount={shownRows}
          aria-colcount={shownCols}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={commit}
          onPointerCancel={cancel}
        >
          {Array.from({ length: shownRows }, (_, row) => (
            <div key={row} role="row" className="tray-row">
              {Array.from({ length: shownCols }, (_, col) => {
                const n = cellOf(row, col)
                const where = `Row ${Math.floor(n / tray.cols) + 1}, cell ${(n % tray.cols) + 1}`
                const c = byCell.get(n)
                const label = c ? `${where}: ${seedLabel(c.seed, seeds)}, ${STATE_NAME[c.state]}` : `${where}: empty`
                return (
                  <button
                    key={n}
                    type="button"
                    role="gridcell"
                    className="tray-cell"
                    data-cell={n}
                    data-state={c?.state ?? 'empty'}
                    style={c ? ({ '--c': colours.get(c.seed) } as CSSProperties) : undefined}
                    aria-label={label}
                    aria-disabled={!canEdit}
                    onClick={e => {
                      if (e.detail === 0) onKeyCell(n)
                    }}
                  >
                    {c?.state === 'up' && <Sprout />}
                    {c?.state === 'failed' && <Cross />}
                  </button>
                )
              })}
            </div>
          ))}
        </div>

        {counts.length > 0 && (
          <ul className="tray-legend" aria-label="Varieties in this tray">
            {counts.map(r => (
              <li key={r.seed}>
                <button
                  type="button"
                  className="tray-legend-chip"
                  aria-pressed={mode === 'sow' && seed === r.seed}
                  style={{ '--c': colours.get(r.seed) } as CSSProperties}
                  onClick={() => {
                    setSeed(r.seed)
                    setMode('sow')
                  }}
                  disabled={!canEdit}
                >
                  <span className="swatch" aria-hidden="true" />
                  {seedLabel(r.seed, seeds)}
                  <span className="muted">{r.cells}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="tray-foot">
          <button type="button" className="button danger-outline" onClick={onDelete} disabled={!canEdit}>
            Delete tray
          </button>
        </div>
      </section>

      <aside className="card pad tray-stats" aria-label="Germination">
        <div className="card-head">
          <h2>Germination</h2>
          <span className="tag">{upPercentText({ up, failed })}</span>
        </div>
        {counts.length === 0 ? (
          <p className="muted">Sow some cells to see how each variety comes up.</p>
        ) : (
          <ul className="germ-list">
            {counts.map(r => (
              <li key={r.seed} style={{ '--c': colours.get(r.seed) } as CSSProperties}>
                <div className="germ-row">
                  <span className="swatch" aria-hidden="true" />
                  <span className="germ-name">{seedLabel(r.seed, seeds)}</span>
                  <strong className="germ-pct">{upPercentText(r)}</strong>
                </div>
                <div
                  className="germ-bar"
                  role="img"
                  aria-label={`${r.up} up, ${r.failed} failed, ${r.waiting} waiting of ${r.cells}`}
                >
                  <span className="up" style={{ flexGrow: r.up }} />
                  <span className="failed" style={{ flexGrow: r.failed }} />
                  <span className="waiting" style={{ flexGrow: r.waiting }} />
                </div>
                <p className="small muted germ-counts">
                  {r.up} up · {r.failed} failed · {r.waiting} waiting
                </p>
              </li>
            ))}
          </ul>
        )}
        <div className="germ-year">
          <p className="eyebrow">{year} so far</p>
          <p>
            <strong>{upPercentText(totals)}</strong>{' '}
            <span className="muted">
              up across {totals.trays} {totals.trays === 1 ? 'tray' : 'trays'} · {totals.cells} cells
              {totals.waiting > 0 ? `, ${totals.waiting} waiting` : ''}
            </span>
          </p>
        </div>
      </aside>
    </div>
  )
}

function Sprout() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 14V7M8 9C8 6 6 4.5 3.5 4.5 3.5 7 5.5 9 8 9ZM8 7.5C8 5 9.8 3 12.5 3 12.5 5.6 10.6 7.5 8 7.5Z" />
    </svg>
  )
}

function Cross() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M5 5l6 6M11 5l-6 6" />
    </svg>
  )
}
