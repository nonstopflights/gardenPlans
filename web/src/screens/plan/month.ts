import type { Season } from '../../data/types'

/** The months the sun model covers: March to October. */
export const MONTHS = [3, 4, 5, 6, 7, 8, 9, 10] as const

const LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export function monthName(m: number, style: 'long' | 'short' = 'long'): string {
  const name = LONG[m - 1] ?? String(m)
  return style === 'short' ? name.slice(0, 3) : name
}

/** The current month, clamped into Mar–Oct: Jan and Feb open on March, Nov and Dec on October. */
export function defaultMonth(now: Date): number {
  const m = now.getMonth() + 1
  if (m < 3) return 3
  if (m > 10) return 10
  return m
}

export function seasonForMonth(m: number): Season {
  if (m <= 5) return 'spring'
  if (m <= 8) return 'summer'
  return 'fall'
}

/** A month from the URL, or `fallback` when it is missing or outside Mar–Oct. */
export function parseMonth(raw: string | null, fallback: number): number {
  const m = Number(raw)
  return raw !== null && Number.isInteger(m) && m >= 3 && m <= 10 ? m : fallback
}

export const formatHours = (h: number): string => h.toFixed(1)
