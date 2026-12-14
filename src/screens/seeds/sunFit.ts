import type { Height, Planting, StaticData } from '../../data/types'

export type Sun = 'full' | 'part' | 'shade'

export interface BedFit {
  id: string
  /** Summer (June to August) average direct sun, hours a day. */
  hours: number
  fits: boolean
}

export interface SunFit {
  /** Hours of direct sun the plant wants. */
  need: number
  /** Beds of the plant's height (every bed when the height is unknown), sunniest first. */
  beds: BedFit[]
}

const SUMMER = ['6', '7', '8']

/** Hours a plant wants: tall fruiting crops want the most, part-sun crops get by on four. */
export function sunNeed(height: Height | undefined, sun: Sun | undefined): number {
  if (sun === 'shade') return 3
  if (sun === 'part') return 4
  return height === 'tall' ? 8 : 6
}

export function summerHours(monthly: StaticData['monthly'], bed: string): number {
  const months = monthly[bed] ?? {}
  const values = SUMMER.map(m => months[m]).filter((v): v is number => typeof v === 'number')
  if (values.length === 0) return 0
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10
}

/** Which beds of the right height get enough summer sun for this packet. */
export function sunFit(
  height: Height | undefined,
  sun: Sun | undefined,
  monthly: StaticData['monthly'],
  planting: Planting,
): SunFit {
  const need = sunNeed(height, sun)
  const beds = planting.beds
    .filter(b => height === undefined || b.height === height)
    .map(b => {
      const hours = summerHours(monthly, b.id)
      return { id: b.id, hours, fits: hours >= need }
    })
    .sort((a, b) => b.hours - a.hours || a.id.localeCompare(b.id))
  return { need, beds }
}
