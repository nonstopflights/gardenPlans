import type { BedPlan, Height, Season, Seed, Site, Slot } from '../data/types'

/** data/sun_needs.json: hours of direct sun a day a crop family wants, with a ceiling for cool crops. */
export type SunNeeds = Record<string, { min: number; max?: number }>
/** data/cropshade.json: month → shaded bed → casting bed → hours of sun lost. */
export type CropShade = Record<string, Record<string, Record<string, number>>>

export type FitKind = 'short' | 'over' | 'ok' | 'none'

export interface Fit {
  kind: FitKind
  /** Hours short of the need, over the ceiling, or (ok) the margin to the nearer limit. */
  by: number
  need?: { min: number; max?: number }
}

/** One crop planned in a bed for a season, as read from the season plan. */
export interface PlanItem {
  name: string
  height: Height
  family: string | null
}

export interface Suggestion {
  seed: Seed
  label: string
  family: string
  height: Height
  /** Average hours over the months the crop is in the ground. */
  avg: number
  margin: number
  need: { min: number; max?: number }
  /** The month (3–10) the crop should be ready, and its day of the month. */
  ready: { month: number; day: number }
  /** The last month (3–10) of the span the sun was averaged over. */
  until: number
  /** A packet on the shelf (true) or only on the wish list. */
  have: boolean
}

/** Mid-month day of the year, March to October. */
const MID: Record<number, number> = { 3: 74, 4: 105, 5: 135, 6: 166, 7: 196, 8: 227, 9: 258, 10: 288 }
const WARM = new Set(['tomato', 'pepper', 'bean'])
/** Days to maturity when a packet's notes don't say. */
const DEFAULT_DAYS: Record<string, number> = { tomato: 75, pepper: 75, bean: 60, brassica: 55, lettuce: 45 }
/** Cool crops are sown in spring (Mar–May) or for fall (Aug–Sep). */
const COOL_MONTHS = new Set([3, 4, 5, 8, 9])

const RANK: Record<FitKind, number> = { short: 0, over: 1, ok: 2, none: 3 }

export function fitHours(needs: SunNeeds, family: string | null, raw: number): Fit {
  const need = family ? needs[family] : undefined
  // Judge the hours as shown (one decimal), so "8.0 h" never reads as short of 8.
  const hours = Math.round(raw * 10) / 10
  if (!need) return { kind: 'none', by: 0 }
  if (hours < need.min) return { kind: 'short', by: need.min - hours, need }
  if (need.max !== undefined && hours > need.max) return { kind: 'over', by: hours - need.max, need }
  const by = need.max === undefined ? hours - need.min : Math.min(hours - need.min, need.max - hours)
  return { kind: 'ok', by, need }
}

/** The worst fit among a bed's crops: short beats over beats ok beats no target. */
export function worstFit(fits: Fit[]): Fit {
  return fits.reduce<Fit>((worst, f) => (RANK[f.kind] < RANK[worst.kind] ? f : worst), { kind: 'none', by: 0 })
}

export const needText = (n: { min: number; max?: number }): string =>
  n.max === undefined ? `${n.min}+ h` : `${n.min}–${n.max} h`

export function statusText(f: Fit): string {
  if (f.kind === 'short') return `Short ${f.by.toFixed(1)} h`
  if (f.kind === 'over') return `Over ${f.by.toFixed(1)} h`
  if (f.kind === 'ok') return 'Meets'
  return 'No target'
}

export function seasonOfMonth(m: number): Season {
  return m <= 5 ? 'spring' : m <= 8 ? 'summer' : 'fall'
}

const FAMILY_WORDS: [string, RegExp][] = [
  ['tomato', /tomat/],
  ['pepper', /pepper|jalape|shishito|poblano|ancho|pasilla|biquinho|chile|chili/],
  ['bean', /bean|lima/],
  ['brassica', /kale|brocc|mizuna|cabbage|collard|arugula|mustard|bok choy|kohlrabi/],
  ['lettuce', /lettuce|mesclun|buttercrunch|romaine/],
]
const TALL = /tomato(?!illo)|tomatoes|pole|lima|trellis|corn|sunflower|okra/
const MEDIUM = /pepper|tomatillo|brocc|squash|zucchini|artichoke|eggplant|chard|melon|cantaloupe|cucumber/
const SHORT = /lettuce|mesclun|arugula|spinach|mizuna|cilantro|kale|beet|onion|shallot|scallion|herb|thyme|chive|oregano|sage|dill|carrot|radish|cumin|basil/
const NOTE = /^(then\b|rest\b|vines\b|caged\b|kept\b)/i

export function familyOf(text: string): string | null {
  const t = text.toLowerCase()
  return FAMILY_WORDS.find(([, re]) => re.test(t))?.[0] ?? null
}

function seedFor(token: string, seeds: Seed[]): Seed | undefined {
  const t = token.toLowerCase()
  if (t.length < 4) return undefined
  // The packet whose name and variety hold the whole token, else one whose variety the token names.
  const whole = seeds.find(s => `${s.name} ${s.variety}`.toLowerCase().includes(t))
  if (whole) return whole
  return seeds.find(s => {
    const v = s.variety.trim().toLowerCase()
    return v.length >= 5 && t.includes(v)
  })
}

function itemFromToken(raw: string, group: string, fallback: Height, seeds: Seed[]): PlanItem | null {
  const edge = /\bedge\b/i.test(raw)
  const name = raw
    .replace(/\s+(on|by|until|along|kept)\b.*$/i, '')
    .replace(/^quick\s+/i, '')
    .trim()
  if (name === '' || NOTE.test(name)) return null
  const seed = seedFor(name, seeds)
  const words = `${name} ${group}`.toLowerCase()
  const family = seed?.family ?? familyOf(name) ?? familyOf(group)
  const height: Height = edge
    ? 'short'
    : (seed?.height ?? (TALL.test(words) ? 'tall' : MEDIUM.test(words) ? 'medium' : SHORT.test(words) ? 'short' : fallback))
  return { name: name.charAt(0).toUpperCase() + name.slice(1), height, family }
}

/** The crops written into one season's slot, read from its free text. */
export function slotItems(slot: Slot | undefined, bedHeight: Height, seeds: Seed[]): PlanItem[] {
  if (!slot || !('crop' in slot)) return []
  if (slot.entries) return slot.entries.flatMap(entry => {
    const seed = seeds.find(s => s.id === entry.seed)
    if (seed) return [{ name: entry.label, family: seed.family, height: seed.height ?? bedHeight }]
    const item = itemFromToken(entry.label, '', bedHeight, seeds)
    return item ? [item] : []
  })
  const items: PlanItem[] = []
  for (const part of slot.crop.split(';')) {
    const colon = part.indexOf(':')
    const group = colon >= 0 ? part.slice(0, colon) : ''
    const list = colon >= 0 ? part.slice(colon + 1) : part
    for (const token of list.split(/,|\band\b/)) {
      const item = itemFromToken(token.trim(), group, bedHeight, seeds)
      if (item) items.push(item)
    }
  }
  return items
}

/** A bed's crops for a season. "Tomatoes until frost" carries the previous season's crops on. */
export function planItems(plan: BedPlan | undefined, season: Season, seeds: Seed[]): PlanItem[] {
  if (!plan) return []
  const slot = plan[season]
  const items = slotItems(slot, plan.height, seeds)
  if (slot && 'crop' in slot && !slot.entries && /\buntil\b/i.test(slot.crop) && season !== 'spring') {
    const before = planItems(plan, season === 'fall' ? 'summer' : 'spring', seeds)
    if (before.length > 0) return before
  }
  return items
}

export function daysToMaturity(seed: Seed): number {
  const m = /(\d+)(?:\s*[-–]\s*(\d+))?\s*days/i.exec(seed.notes ?? '')
  if (m) return Number(m[2] ?? m[1])
  return DEFAULT_DAYS[seed.family] ?? 60
}

/** How a packet reads in a list: its name, with the variety unless the name already says it. */
export function seedLabel(seed: Seed): string {
  const v = seed.variety.trim()
  return v === '' || seed.name.toLowerCase().includes(v.toLowerCase()) ? seed.name : `${seed.name} ${v}`
}

function dayOfYear(mmdd: string): number {
  const [m, d] = mmdd.split('-').map(Number)
  return Math.round((Date.UTC(2027, m - 1, d) - Date.UTC(2027, 0, 1)) / 86400000) + 1
}

function dateOf(doy: number): { month: number; day: number } {
  const d = new Date(Date.UTC(2027, 0, doy))
  return { month: d.getUTCMonth() + 1, day: d.getUTCDate() }
}

/**
 * The best packets to sow or set out in a bed in a month, best first: in time before frost,
 * and with the bed's sun over the months the crop is in the ground meeting the family's need.
 * One packet per family; a packet on the shelf beats a wish-list one.
 */
export function suggest(opts: {
  month: number
  hours: (month: number) => number
  seeds: Seed[]
  needs: SunNeeds
  frost: Site['frost']
  limit?: number
}): Suggestion[] {
  const { month, hours, seeds, needs, frost, limit = 3 } = opts
  const mid = MID[month]
  if (mid === undefined) return []
  const lastSpring = dayOfYear(frost.lastSpring)
  const firstFall = dayOfYear(frost.firstFall)
  const best = new Map<string, Suggestion>()
  for (const seed of seeds) {
    const need = needs[seed.family]
    if (!need || seed.status === 'past') continue
    const days = daysToMaturity(seed)
    const warm = WARM.has(seed.family)
    const inTime = warm
      ? mid >= lastSpring + 10 && mid + days <= firstFall
      : COOL_MONTHS.has(month) && mid + days <= firstFall + 50
    if (!inTime) continue
    const until = Math.min(month + Math.max(1, Math.round(days / 30)), 10)
    const span: number[] = []
    for (let m = month; m <= until; m++) span.push(hours(m))
    const avg = span.reduce((a, b) => a + b, 0) / span.length
    const fit = fitHours(needs, seed.family, avg)
    if (fit.kind !== 'ok') continue
    const s: Suggestion = {
      seed,
      label: seedLabel(seed),
      family: seed.family,
      height: seed.height ?? 'medium',
      avg,
      margin: fit.by,
      need,
      ready: dateOf(mid + days),
      until,
      have: seed.status === 'current',
    }
    const prev = best.get(seed.family)
    if (!prev || (s.have && !prev.have) || (s.have === prev.have && s.margin > prev.margin)) best.set(seed.family, s)
  }
  return [...best.values()].sort((a, b) => b.margin - a.margin).slice(0, limit)
}

/** Where a crop goes across a bed: tall on the north edge, short on the south. */
export const bandOf = (h: Height): 0 | 1 | 2 => (h === 'tall' ? 0 : h === 'medium' ? 1 : 2)

/** Crop shade worth a note (0.4 h or more) in a month, cast on a bed or by it. */
export function cropShadeFor(shade: CropShade, month: number, bed: string) {
  const byMonth = shade[String(month)] ?? {}
  const received = Object.entries(byMonth[bed] ?? {})
    .filter(([, h]) => h >= 0.4)
    .map(([from, h]) => ({ bed: from, hours: h }))
  const cast = Object.entries(byMonth)
    .filter(([dst]) => dst !== bed)
    .map(([dst, srcs]) => ({ bed: dst, hours: srcs[bed] ?? 0 }))
    .filter(x => x.hours >= 0.4)
  const desc = (a: { hours: number }, b: { hours: number }) => b.hours - a.hours
  return { received: received.sort(desc), cast: cast.sort(desc) }
}
