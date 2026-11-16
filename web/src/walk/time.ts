import { defaultMonth } from '../screens/plan/month'

/** The walkthrough's sun runs on the plan year. */
export const WALK_YEAR = 2027
export const DAYS_IN_YEAR = 365

/** Day of year (1-based) → [month, day] in the plan year. */
export function dateOf(doy: number): [number, number] {
  const d = new Date(Date.UTC(WALK_YEAR, 0, doy))
  return [d.getUTCMonth() + 1, d.getUTCDate()]
}

export function dayOfYear(m: number, d: number): number {
  return Math.round((Date.UTC(WALK_YEAR, m - 1, d) - Date.UTC(WALK_YEAR, 0, 0)) / 86400000)
}

/** Today's month and day in the plan year; outside Mar–Oct, the 15th of the nearer of March and October. */
export function defaultDay(now: Date): number {
  const m = now.getMonth() + 1
  const clamped = defaultMonth(now)
  return clamped === m ? dayOfYear(m, now.getDate()) : dayOfYear(clamped, 15)
}

export function formatTime(minutes: number): string {
  let h = Math.floor(minutes / 60)
  const mm = Math.round(minutes % 60)
  const ap = h >= 12 && h < 24 ? 'PM' : 'AM'
  h = h % 12 || 12
  return `${h}:${String(mm).padStart(2, '0')} ${ap}`
}
