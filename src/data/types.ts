export type Season = 'spring' | 'summer' | 'fall'
export type Height = 'tall' | 'medium' | 'short'

export const SEASONS: readonly Season[] = ['spring', 'summer', 'fall']

/** Mirrors data/site.json. */
export interface Site {
  name: string
  place: string
  latitude: number
  longitude: number
  timeZone: string
  frost: { lastSpring: string; firstFall: string }
  bedFrame: { uBearingDegrees: number; vBearingDegrees: number; units: string; note?: string }
  months: number[]
}

/** A bed in the bed-aligned u/v frame: rectangles have L and W, the round bed has d. */
export interface Bed {
  id: string
  u: number
  v: number
  L?: number
  W?: number
  d?: number
}

export interface Plant {
  activity?: import("./activity").Activity[]
  id: string
  name: string
  variety: string
  family: string
  tray: number | null
  height: Height
  seedsReady: boolean
  bed: string
  season: Season
  /** Seed library id (contract 1.3.0, optional). */
  seed?: string
  notes?: string
}

/** A season board entry. Keep the written label even if its library record is removed. */
export interface SeasonCrop {
  label: string
  seed?: string
  plant?: string
}

export type Slot = { crop: string; note?: string; entries?: SeasonCrop[] } | { resting: true; note?: string }

export interface BedPlan {
  id: string
  height: Height
  spring: Slot
  summer: Slot
  fall: Slot
}

export interface Planting {
  year: number
  seasons: Season[]
  beds: BedPlan[]
}

/** Direct sun in one bed for one month: total hours, the five time-of-day bins, sun az/alt at noon. */
export interface MonthSun {
  tot: number
  bins: [number, number, number, number, number]
  az: number
  alt: number
}

/** A seed in the library (data/seeds.json, contract 1.3.0). */
export interface Seed {
  id: string
  name: string
  variety: string
  family: string
  height?: Height
  status: 'current' | 'want' | 'past'
  notes?: string
}

export type CellState = 'sown' | 'up' | 'failed'
export const CELL_STATES: readonly CellState[] = ['sown', 'up', 'failed']

/** One sown cell; cell is the row-major index, row * cols + col. */
export interface TrayCell {
  cell: number
  seed: string
  state: CellState
}

/** A sowing tray (data/trays.json, contract 1.4.0). Empty cells are left out. */
export interface Tray {
  id: string
  name: string
  /** Sowing date, YYYY-MM-DD. */
  sown: string
  rows: number
  cols: number
  cells: TrayCell[]
  notes?: string
}

/** One photo in data/photos.json; the image file sits in media/photos/. */
export interface Photo {
  id: string
  file: string
  /** YYYY-MM-DD. */
  takenOn: string
  /** Seed library id the photo shows. */
  seed?: string
  source?: string
}

/** One entry in data/journal.json. */
export interface JournalEntry {
  id: string
  /** YYYY-MM-DD. */
  date: string
  plant?: string
  seed?: string
  bed?: string
  text: string
}

export interface StaticData {
  site: Site
  beds: Bed[]
  /** Sun hours per day by bed, then by month number ("3".."10"). From bed_results.json[bed].monthly. */
  monthly: Record<string, Record<string, number>>
  /** direction.json: bed → month number → time-of-day split. */
  direction: Record<string, Record<string, MonthSun>>
  plants: Plant[]
  planting: Planting
  /** Empty when the manifest predates contract 1.3.0. */
  seeds: Seed[]
  /** Empty when the manifest predates contract 1.4.0. */
  trays: Tray[]
  /** sun_needs.json: hours a crop family wants. Empty when the manifest has none. */
  sunNeeds: Record<string, { min: number; max?: number }>
  /** cropshade.json: month → shaded bed → casting bed → hours lost. Empty when the manifest has none. */
  cropShade: Record<string, Record<string, Record<string, number>>>
  /** data/photos.json; empty or missing when the manifest has none. */
  photos?: Photo[]
  /** data/journal.json; empty or missing when the manifest has none. */
  journal?: JournalEntry[]
}
