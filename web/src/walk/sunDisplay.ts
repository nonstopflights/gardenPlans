import { dayTimes, localToUtcMs, solarPosition } from '../sun/solar'
import { WALK_YEAR, dayOfYear } from './time'

export const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const MONTH_FULL = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

/** The growing season the walkthrough's month scrubber covers. */
export const SEASON_MONTHS = [3, 4, 5, 6, 7, 8, 9, 10]

/** Two-hour steps for the time scrubber, in minutes after midnight: 6 AM to 8 PM. */
export const HOUR_STEPS = [6, 8, 10, 12, 14, 16, 18, 20].map(h => h * 60)

const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest']

export function compassName(az: number): string {
  return COMPASS[((Math.round(az / 45) % 8) + 8) % 8]
}

export function sunAt(m: number, d: number, minutes: number, lat: number, lon: number) {
  return solarPosition(localToUtcMs(WALK_YEAR, m, d, minutes / 60), lat, lon)
}

export function daysInMonth(m: number): number {
  return new Date(Date.UTC(WALK_YEAR, m, 0)).getUTCDate()
}

/** The same day of the month in another month, clamped to that month's length. */
export function moveToMonth(m: number, d: number): number {
  return dayOfYear(m, Math.min(d, daysInMonth(m)))
}

/** The sun's highest point on the 15th of a month, in degrees. */
export function noonHeight(m: number, lat: number, lon: number, d = 15): number {
  const t = dayTimes(WALK_YEAR, m, d, lat, lon)
  return sunAt(m, d, t.noon * 60, lat, lon).alt
}

const STOPS: [number, [number, number, number]][] = [
  [0, [228, 228, 231]],
  [15, [254, 243, 199]],
  [35, [252, 211, 77]],
  [55, [245, 158, 11]],
  [75, [194, 65, 12]],
]

/** Swatch colour for a sun altitude: pale when low, deep amber when high, dark when down. */
export function altitudeColor(alt: number): string {
  if (alt <= 0) return 'rgb(63, 63, 70)'
  for (let i = 1; i < STOPS.length; i++) {
    const [a1, c1] = STOPS[i]
    if (alt <= a1) {
      const [a0, c0] = STOPS[i - 1]
      const t = (alt - a0) / (a1 - a0)
      const c = c0.map((v, k) => Math.round(v + (c1[k] - v) * t))
      return `rgb(${c[0]}, ${c[1]}, ${c[2]})`
    }
  }
  const c = STOPS[STOPS.length - 1][1]
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`
}

/** Hours as "14h 32m". */
export function formatDuration(hours: number): string {
  const total = Math.round(hours * 60)
  return `${Math.floor(total / 60)}h ${String(total % 60).padStart(2, '0')}m`
}

/** The two-hour step a time sits in, or -1 before 6 AM. */
export function hourStepIndex(minutes: number): number {
  let idx = -1
  for (let i = 0; i < HOUR_STEPS.length; i++) if (minutes >= HOUR_STEPS[i] - 60) idx = i
  return idx
}
