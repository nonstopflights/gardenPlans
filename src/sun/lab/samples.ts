// Sun samples the GPU sums over. Each sample is one sun position with a weight:
//   hours mode  → weight is the time step in hours, so the sum is direct-sun hours
//   light mode  → weight is the direct beam on a flat bed over that step, in mol/m² of PAR
// Diffuse sky light doesn't depend on the sun's direction, so it is summed separately
// and later scaled by each spot's sky view factor.
import { RAD, easternOffsetHours, localToUtcMs, solarPosition } from '../solar'
import { leafT } from '../shadow'
import { PAR_MOL_PER_J, clearSky } from './clearsky'

export interface SunSample {
  /** Unit step towards the sun, east and north components of the horizontal direction. */
  sx: number
  sy: number
  /** tan(altitude). */
  ta: number
  weight: number
  /** Deciduous transmittance on that day. */
  leaf: number
}

export interface SampleSet {
  samples: SunSample[]
  /** Diffuse PAR on open ground over the whole set, mol/m² (0 in hours mode). */
  diffuse: number
  /** How many days the set spans, to turn sums into per-day averages. */
  days: number
  /** Daylight hours summed over the set (sun above 1°). */
  daylight: number
}

export interface Site {
  lat: number
  lon: number
}

export const dayOfYear = (y: number, m: number, d: number) =>
  Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 86400000)

export const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()

function sampleAt(site: Site, utcMs: number, doy: number, weight: (alt: number) => number): SunSample | null {
  const sun = solarPosition(utcMs, site.lat, site.lon)
  if (sun.alt <= 1) return null
  return {
    sx: Math.sin(sun.az * RAD),
    sy: Math.cos(sun.az * RAD),
    ta: Math.tan(sun.alt * RAD),
    weight: weight(sun.alt),
    leaf: leafT(doy),
  }
}

/** The sun at one moment, weight 1: the sum is the fraction of direct sun at that instant. */
export function instantSamples(site: Site, y: number, m: number, d: number, hours: number): SampleSet {
  const s = sampleAt(site, localToUtcMs(y, m, d, hours), dayOfYear(y, m, d), () => 1)
  return { samples: s ? [s] : [], diffuse: 0, days: 1, daylight: s ? 1 : 0 }
}

/**
 * Direct-sun hours over the given days, same clock and step as dailyHours() in ../shadow.ts:
 * 04:00 to 21:00, sun sampled mid-step, skipped while below 1°.
 */
export function hoursSamples(site: Site, days: [number, number, number][], stepMin = 15): SampleSet {
  const samples: SunSample[] = []
  let daylight = 0
  for (const [y, m, d] of days) {
    const doy = dayOfYear(y, m, d)
    for (let t = 4; t < 21; t += stepMin / 60) {
      const s = sampleAt(site, localToUtcMs(y, m, d, t + stepMin / 120), doy, () => stepMin / 60)
      if (!s) continue
      samples.push(s)
      daylight += stepMin / 60
    }
  }
  return { samples, diffuse: 0, days: days.length, daylight }
}

/** Clear-sky PAR (ASHRAE model) over the given days: direct beam per sample, diffuse as one total. */
export function clearSkySamples(site: Site, days: [number, number, number][], stepMin = 15): SampleSet {
  const samples: SunSample[] = []
  let diffuse = 0
  let daylight = 0
  const dt = stepMin * 60
  for (const [y, m, d] of days) {
    const doy = dayOfYear(y, m, d)
    for (let t = 4; t < 21; t += stepMin / 60) {
      const utc = localToUtcMs(y, m, d, t + stepMin / 120)
      const alt = solarPosition(utc, site.lat, site.lon).alt
      const sky = clearSky(alt, m)
      diffuse += sky.dhi * dt * PAR_MOL_PER_J
      const s = sampleAt(site, utc, doy, a => sky.dni * Math.sin(a * RAD) * dt * PAR_MOL_PER_J)
      if (!s) continue
      samples.push(s)
      daylight += stepMin / 60
    }
  }
  return { samples, diffuse, days: days.length, daylight }
}

export interface WeatherHour {
  /** Start of the hour the values average over, UTC ms. */
  startMs: number
  /** Direct normal irradiance, W/m². */
  dni: number
  /** Diffuse horizontal irradiance, W/m². */
  dhi: number
}

/** Wall-clock Eastern date of a UTC instant, as a Date whose UTC fields read as local. */
function localDate(utcMs: number): Date {
  const guess = new Date(utcMs - 5 * 3600000)
  const off = easternOffsetHours(guess.getUTCFullYear(), guess.getUTCMonth() + 1, guess.getUTCDate())
  return new Date(utcMs + off * 3600000)
}

/**
 * Measured (reanalysis) light: each hour's DNI and DHI, with the sun sampled every
 * `stepMin` inside the hour so shadows still sweep smoothly.
 */
export function weatherSamples(site: Site, hours: WeatherHour[], stepMin = 10): SampleSet {
  const samples: SunSample[] = []
  let diffuse = 0
  let daylight = 0
  const dayKeys = new Set<string>()
  const sub = Math.round(60 / stepMin)
  const dt = stepMin * 60
  for (const h of hours) {
    const date = localDate(h.startMs)
    dayKeys.add(date.toISOString().slice(0, 10))
    diffuse += h.dhi * 3600 * PAR_MOL_PER_J
    if (h.dni <= 0) continue
    const doy = dayOfYear(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
    for (let k = 0; k < sub; k++) {
      const s = sampleAt(site, h.startMs + (k + 0.5) * dt * 1000, doy, a => h.dni * Math.sin(a * RAD) * dt * PAR_MOL_PER_J)
      if (!s) continue
      samples.push(s)
      daylight += stepMin / 60
    }
  }
  return { samples, diffuse, days: Math.max(1, dayKeys.size), daylight }
}

/** Every `every`-th day of a month, starting mid-stride so the days spread evenly. */
export function monthDays(y: number, m: number, every = 3): [number, number, number][] {
  const n = daysInMonth(y, m)
  const out: [number, number, number][] = []
  for (let d = Math.ceil(every / 2); d <= n; d += every) out.push([y, m, d])
  return out
}
