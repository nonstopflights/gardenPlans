import { describe, expect, it } from 'vitest'
import type { Bed } from '../../data/types'
import { readRepoJSON } from '../../test/repo'
import { RAD, localToUtcMs, solarPosition } from '../solar'
import { dailyHours, leafT, makeModel, sunlit } from '../shadow'
import { bedStats, enToUV, onBed, uvToEN } from './beds'
import { clearSky } from './clearsky'
import { buildField, sunlitField } from './field'
import { archiveUrl, parseArchive, roundCoord } from './openmeteo'
import { clearSkySamples, hoursSamples, monthDays, weatherSamples } from './samples'

const dsm = readRepoJSON('data/dsm.json')
const site = (() => {
  const m = makeModel(dsm)
  return { lat: m.lat, lon: m.lon }
})()

// Small deterministic PRNG so failures are reproducible.
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}

describe('field encodes the DSM the way sunlit() reads it', () => {
  it('matches sunlit() at random points and times', () => {
    const model = makeModel(dsm)
    const f = buildField(model)
    const r = rng(7)
    for (let k = 0; k < 400; k++) {
      const E = model.E0 + r() * model.W * model.res
      const N = model.N1 - r() * model.H * model.res
      const m = 1 + Math.floor(r() * 12)
      const t = 6 + r() * 13
      const sun = solarPosition(localToUtcMs(2026, m, 15, t), model.lat, model.lon)
      if (sun.alt <= 1) continue
      const doy = Math.round((Date.UTC(2026, m - 1, 15) - Date.UTC(2026, 0, 0)) / 86400000)
      const cpu = sunlit(model, E, N, 0.5, sun, doy)
      const s = { sx: Math.sin(sun.az * RAD), sy: Math.cos(sun.az * RAD), ta: Math.tan(sun.alt * RAD) }
      const got = sunlitField(f, E, N, 0.5, s, leafT(doy))
      expect(got).toBeCloseTo(cpu, 5)
    }
  })

  it('still matches with an obstacle group switched off', () => {
    const model = makeModel(dsm)
    const key = Object.keys(model.groups)[0]
    model.groups[key].on = false
    const f = buildField(model)
    const sun = solarPosition(localToUtcMs(2026, 6, 21, 16), model.lat, model.lon)
    const s = { sx: Math.sin(sun.az * RAD), sy: Math.cos(sun.az * RAD), ta: Math.tan(sun.alt * RAD) }
    const r = rng(11)
    for (let k = 0; k < 200; k++) {
      const E = model.E0 + r() * model.W * model.res
      const N = model.N1 - r() * model.H * model.res
      expect(sunlitField(f, E, N, 0.5, s, 0.08)).toBeCloseTo(sunlit(model, E, N, 0.5, sun, 172), 5)
    }
  })

  it('an added solid obstacle shades the ground behind it', () => {
    const model = makeModel(dsm)
    const sun = solarPosition(localToUtcMs(2026, 6, 21, 13), model.lat, model.lon)
    const s = { sx: Math.sin(sun.az * RAD), sy: Math.cos(sun.az * RAD), ta: Math.tan(sun.alt * RAD) }
    // Put a 6 m shed 2 m towards the sun from a point in open ground.
    const [E, N] = uvToEN(-5, -13)
    const before = sunlitField(buildField(model), E, N, 0.5, s, 0.08)
    const shed = { id: 1, kind: 'solid' as const, E: E + 2 * s.sx, N: N + 2 * s.sy, r: 1, top: 6, base: 0, shape: 'round' as const }
    const after = sunlitField(buildField(model, [shed]), E, N, 0.5, s, 0.08)
    expect(after).toBe(0)
    expect(before).toBeGreaterThanOrEqual(after)
  })
})

describe('samples', () => {
  it('hour samples sum to the same daylight as dailyHours()', () => {
    const model = makeModel(dsm)
    const set = hoursSamples(site, [[2026, 6, 21]], 15)
    const { daylight } = dailyHours(model, [], 2026, 6, 21, 15)
    expect(set.daylight).toBeCloseTo(daylight, 6)
    expect(set.samples.reduce((a, s) => a + s.weight, 0)).toBeCloseTo(daylight, 6)
    expect(daylight).toBeGreaterThan(14)
    expect(daylight).toBeLessThan(15.5)
  })

  it('weighted CPU march over hour samples equals dailyHours() at a point', () => {
    const model = makeModel(dsm)
    const f = buildField(model)
    const [E, N] = uvToEN(-3, -12)
    const set = hoursSamples(site, [[2026, 9, 15]], 15)
    const viaSamples = set.samples.reduce((a, s) => a + s.weight * sunlitField(f, E, N, 0.5, s, s.leaf), 0)
    const cpu = dailyHours(model, [[E, N, 0.5]], 2026, 9, 15, 15).hours[0]
    expect(viaSamples).toBeCloseTo(cpu, 4)
  })

  it('monthDays spreads days through the month', () => {
    expect(monthDays(2026, 6, 3).map(d => d[2])).toEqual([2, 5, 8, 11, 14, 17, 20, 23, 26, 29])
    expect(monthDays(2026, 2, 3).at(-1)![2]).toBeLessThanOrEqual(28)
  })

  it('clear-sky DLI in open ground is plausible for June and December', () => {
    const daily = (m: number) => {
      const set = clearSkySamples(site, [[2026, m, 21]], 15)
      return set.samples.reduce((a, s) => a + s.weight, 0) + set.diffuse
    }
    // Full sun on a clear day: roughly 50–65 mol/m²/day at midsummer, 15–25 at midwinter at 40° N.
    expect(daily(6)).toBeGreaterThan(45)
    expect(daily(6)).toBeLessThan(70)
    expect(daily(12)).toBeGreaterThan(12)
    expect(daily(12)).toBeLessThan(28)
  })

  it('weather samples skip dark hours and count each local day once', () => {
    const start = Date.UTC(2025, 5, 1, 4)
    const hours = Array.from({ length: 48 }, (_, k) => ({ startMs: start + k * 3600000, dni: 500, dhi: 100 }))
    const set = weatherSamples(site, hours, 10)
    expect(set.days).toBe(2)
    expect(set.samples.length).toBeGreaterThan(0)
    expect(set.samples.length).toBeLessThan(48 * 6)
    // Winter: local midnight is 05:00 UTC.
    const jan = Array.from({ length: 48 }, (_, k) => ({ startMs: Date.UTC(2025, 0, 10, 5) + k * 3600000, dni: 0, dhi: 50 }))
    expect(weatherSamples(site, jan, 10).days).toBe(2)
  })
})

describe('clearSky', () => {
  it('is zero-ish at the horizon and strongest high up', () => {
    expect(clearSky(1, 6).dni).toBeLessThan(clearSky(60, 6).dni)
    expect(clearSky(60, 6).dni).toBeGreaterThan(700)
    expect(clearSky(60, 6).dni).toBeLessThan(1000)
    expect(clearSky(60, 6).dhi).toBeGreaterThan(50)
    expect(clearSky(60, 6).dhi).toBeLessThan(200)
  })
})

describe('openmeteo', () => {
  it('rounds the location to 0.1° before building the URL', () => {
    expect(roundCoord(39.93198)).toBe(39.9)
    const url = archiveUrl(39.93198, -76.28046, '2025-06-01', '2025-06-30')
    expect(url).toContain('latitude=39.9&')
    expect(url).toContain('longitude=-76.3&')
    expect(url).not.toContain('39.93')
    expect(url).not.toContain('76.28')
  })

  it('treats each value as the hour before its label and drops gaps', () => {
    const hours = parseArchive({
      hourly: {
        time: ['2025-06-01T13:00', '2025-06-01T14:00', '2025-06-01T15:00'],
        direct_normal_irradiance: [800, null, 600],
        diffuse_radiation: [120, 110, 100],
      },
    })
    expect(hours).toEqual([
      { startMs: Date.UTC(2025, 5, 1, 12), dni: 800, dhi: 120 },
      { startMs: Date.UTC(2025, 5, 1, 14), dni: 600, dhi: 100 },
    ])
    expect(() => parseArchive({})).toThrow()
  })
})

describe('beds', () => {
  const beds = readRepoJSON<Bed[]>('data/beds.json')

  it('u/v and east/north round-trip', () => {
    const [E, N] = uvToEN(3.2, -7.5)
    const [u, v] = enToUV(E, N)
    expect(u).toBeCloseTo(3.2, 9)
    expect(v).toBeCloseTo(-7.5, 9)
  })

  it('every bed contains its own centre and has cells on the grid', () => {
    const model = makeModel(dsm)
    const grid = new Float32Array(model.W * model.H).fill(4)
    const stats = bedStats(beds, model, grid)
    for (const b of beds) {
      const [E, N] = uvToEN(b.u, b.v)
      expect(onBed(b, E, N)).toBe(true)
      expect(stats[b.id].cells).toBeGreaterThan(0)
      expect(stats[b.id].mean).toBe(4)
    }
  })
})
