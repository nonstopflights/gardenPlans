import type { CellState, Seed, Tray, TrayCell } from '../../data/types'

const cap = (s: string) => (s === '' ? s : s[0]!.toUpperCase() + s.slice(1))

/** "Tomato Mushroom Basket"; the id when the seed is not in the library. */
export function seedLabel(id: string, seeds: Seed[]): string {
  const seed = seeds.find(s => s.id === id)
  if (!seed) return id
  return seed.variety === '' ? cap(seed.name) : `${cap(seed.name)} ${seed.variety}`
}

/** Check mode taps go sown → up → failed → sown. */
export function nextState(state: CellState): CellState {
  return state === 'sown' ? 'up' : state === 'up' ? 'failed' : 'sown'
}

export interface VarietyCount {
  seed: string
  cells: number
  up: number
  failed: number
  waiting: number
}

/** One row per seed, in the order it first appears in the tray. */
export function germination(cells: TrayCell[]): VarietyCount[] {
  const rows = new Map<string, VarietyCount>()
  for (const c of [...cells].sort((a, b) => a.cell - b.cell)) {
    const row = rows.get(c.seed) ?? { seed: c.seed, cells: 0, up: 0, failed: 0, waiting: 0 }
    row.cells++
    if (c.state === 'up') row.up++
    else if (c.state === 'failed') row.failed++
    else row.waiting++
    rows.set(c.seed, row)
  }
  return [...rows.values()]
}

/**
 * Whole-number percent of decided cells (up or failed) that came up, or null before any are decided.
 * Waiting cells are left out: counting them as misses made a fresh tray read as a poor one.
 */
export const upPercent = (r: { up: number; failed: number }): number | null =>
  r.up + r.failed === 0 ? null : Math.round((r.up / (r.up + r.failed)) * 100)

/** "50%", or "—" while nothing has come up or failed yet. */
export const upPercentText = (r: { up: number; failed: number }): string => {
  const p = upPercent(r)
  return p === null ? '—' : `${p}%`
}

/** Totals for every tray sown in `year`. */
export function yearTotals(trays: Tray[], year: string) {
  const sameYear = trays.filter(t => t.sown.startsWith(`${year}-`))
  const all = germination(sameYear.flatMap(t => t.cells.map(c => ({ ...c, seed: '' }))))[0]
  return { trays: sameYear.length, cells: all?.cells ?? 0, up: all?.up ?? 0, failed: all?.failed ?? 0, waiting: all?.waiting ?? 0 }
}

/** The tray's cells with `changes` applied (null clears a cell), in cell order. */
export function withChanges(cells: TrayCell[], changes: Map<number, TrayCell | null>): TrayCell[] {
  const byCell = new Map(cells.map(c => [c.cell, c]))
  for (const [cell, change] of changes) {
    if (change === null) byCell.delete(cell)
    else byCell.set(cell, change)
  }
  return [...byCell.values()].sort((a, b) => a.cell - b.cell)
}

/** Today in local time, YYYY-MM-DD. */
export function today(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`
}

/** Whole days from `from` to `to`, both YYYY-MM-DD. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}
