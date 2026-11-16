import { describe, expect, it } from 'vitest'
import { dayTimes, easternOffsetHours, localToUtcMs, solarPosition } from './solar'
import { leafT } from './shadow'
import { readRepoJSON } from '../test/repo'

interface Fixture {
  lat: number
  lon: number
  limb: number
  positions: { y: number; m: number; d: number; h: number; utcMs: number; alt: number; az: number; decl: number; eqt: number }[]
  offsets: { y: number; m: number; d: number; offset: number }[]
  days: { y: number; m: number; d: number; sunrise: number; noon: number; sunset: number }[]
  leaf: { doy: number; t: number }[]
}

const fx = readRepoJSON<Fixture>('app/Tests/GardenKitTests/Fixtures/sun.json')

describe('solar engine against the Swift fixture', () => {
  it('has fixture entries', () => {
    expect(fx.positions.length).toBeGreaterThan(0)
    expect(fx.offsets.length).toBeGreaterThan(0)
    expect(fx.days.length).toBeGreaterThan(0)
    expect(fx.leaf.length).toBeGreaterThan(0)
  })

  it.each(fx.positions)('position $y-$m-$d $h h', e => {
    const utcMs = localToUtcMs(e.y, e.m, e.d, e.h)
    expect(utcMs).toBe(e.utcMs)
    const s = solarPosition(utcMs, fx.lat, fx.lon)
    expect(Math.abs(s.alt - e.alt)).toBeLessThan(1e-6)
    expect(Math.abs(s.az - e.az)).toBeLessThan(1e-6)
    expect(Math.abs(s.decl - e.decl)).toBeLessThan(1e-6)
    expect(Math.abs(s.eqt - e.eqt)).toBeLessThan(1e-6)
  })

  it.each(fx.offsets)('eastern offset $y-$m-$d', e => {
    expect(easternOffsetHours(e.y, e.m, e.d)).toBe(e.offset)
  })

  it.each(fx.days)('sunrise, noon and sunset $y-$m-$d', e => {
    const t = dayTimes(e.y, e.m, e.d, fx.lat, fx.lon)
    expect(Math.abs(t.sunrise - e.sunrise)).toBeLessThan(1 / 60)
    expect(Math.abs(t.noon - e.noon)).toBeLessThan(1 / 60)
    expect(Math.abs(t.sunset - e.sunset)).toBeLessThan(1 / 60)
  })

  it.each(fx.leaf)('leaf transmittance on day $doy', e => {
    expect(Math.abs(leafT(e.doy) - e.t)).toBeLessThan(1e-9)
  })
})
