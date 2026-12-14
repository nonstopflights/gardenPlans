import type { Bed, Planting, Seed, StaticData } from '../../data/types'
import {
  fitHours,
  planItems,
  seasonOfMonth,
  suggest,
  worstFit,
  type Fit,
  type FitKind,
  type PlanItem,
  type Suggestion,
} from '../../sun/suggest'

/** Status colours for a bed's fit: meets, short, over, no target. */
export const STATUS: Record<FitKind, string> = { ok: '#1F7A4D', short: '#C0352B', over: '#B25E00', none: '#AEAEB2' }
export const STATUS_WORD: Record<FitKind, string> = { ok: 'Meets', short: 'Low sun', over: 'Over', none: '—' }

/** The garden drawn as equal tiles: row A on the north side with the round bed after A1, row B under it. */
const LAYOUT: (string | null)[][] = [
  ['A1', 'R', 'A2', 'A3', 'A4', 'A5', 'A6'],
  ['B1', null, 'B2', 'B3', 'B4', 'B5', 'B6'],
]

/** The tile rows for these beds, 7 across. Beds the layout doesn't know go on extra rows. */
export function tileRows(beds: Bed[]): (string | null)[][] {
  const ids = new Set(beds.map(b => b.id))
  const rows = LAYOUT.map(r => r.map(id => (id && ids.has(id) ? id : null))).filter(r => r.some(Boolean))
  const known = new Set(LAYOUT.flat())
  const rest = beds.map(b => b.id).filter(id => !known.has(id))
  for (let i = 0; i < rest.length; i += 7) rows.push(rest.slice(i, i + 7))
  return rows
}

export const isRound = (beds: Bed[], id: string) => beds.find(b => b.id === id)?.d !== undefined

/** Everything the Sun and Bed planner views read about a bed in a month. */
export interface Focus {
  hours: (bed: string, month: number) => number
  items: (bed: string, month: number) => PlanItem[]
  fit: (bed: string, month: number) => Fit
  itemFit: (item: PlanItem, hours: number) => Fit
  picks: (bed: string, month: number) => Suggestion[]
}

export function makeFocus(data: StaticData, planting: Planting | null, seeds: Seed[]): Focus {
  const cache = new Map<string, unknown>()
  const memo = <T>(key: string, f: () => T): T => {
    if (!cache.has(key)) cache.set(key, f())
    return cache.get(key) as T
  }
  const hours = (b: string, m: number) => data.monthly[b]?.[String(m)] ?? 0
  const items = (b: string, m: number) =>
    memo(`i${b}${seasonOfMonth(m)}`, () =>
      planItems(planting?.beds.find(p => p.id === b), seasonOfMonth(m), seeds),
    )
  const itemFit = (item: PlanItem, h: number) => fitHours(data.sunNeeds, item.family, h)
  const fit = (b: string, m: number) => worstFit(items(b, m).map(i => itemFit(i, hours(b, m))))
  const picks = (b: string, m: number) =>
    memo(`s${b}${m}`, () =>
      suggest({ month: m, hours: mm => hours(b, mm), seeds, needs: data.sunNeeds, frost: data.site.frost }),
    )
  return { hours, items, fit, itemFit, picks }
}

/** "Tomato Cherokee Purple" → "Tomato": the first word, for tight spaces. */
export const firstWord = (s: string) => s.split(' ')[0]

/** "Cherokee Purple, Buratino +1", or `empty` when nothing is planned. */
export function itemsLine(items: PlanItem[], take: number, empty: string): string {
  if (items.length === 0) return empty
  const shown = items.slice(0, take).map(i => i.name).join(', ')
  return items.length > take ? `${shown} +${items.length - take}` : shown
}
