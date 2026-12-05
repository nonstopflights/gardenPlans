import type { Season } from '../../data/types'

/** The months the sun model covers: March to October. */
export const MONTHS = [3, 4, 5, 6, 7, 8, 9, 10] as const

const LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export function monthName(m: number, style: 'long' | 'short' = 'long'): string {
  const name = LONG[m - 1] ?? String(m)
  return style === 'short' ? name.slice(0, 3) : name
}

/**
 * The current month inside Mar–Oct; outside it, March. Off-season the useful question is what the
 * coming season holds, and opening on October showed every bed at its worst.
 */
export function defaultMonth(now: Date): number {
  const m = now.getMonth() + 1
  return m >= 3 && m <= 10 ? m : 3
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

// Plan and the walkthrough share the month a person last looked at, for this tab only, so moving
// between them doesn't jump back to today's month.
const MONTH_KEY = 'garden.month'

export function storedMonth(): number | null {
  try {
    const m = Number(sessionStorage.getItem(MONTH_KEY))
    return Number.isInteger(m) && m >= 3 && m <= 10 ? m : null
  } catch {
    return null
  }
}

export function rememberMonth(m: number): void {
  try {
    sessionStorage.setItem(MONTH_KEY, String(m))
  } catch {
    // Storage can be blocked (private mode); the month just won't carry over.
  }
}
