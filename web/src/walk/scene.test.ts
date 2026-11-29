import { describe, expect, it } from 'vitest'
import { bareEarth, sunDirection } from './scene'

const LAT = 39.93198
const LON = -76.28046
const DEG = 180 / Math.PI

describe('sunDirection', () => {
  it('points due south at about 73.5° on the June solstice at solar noon', () => {
    const [x, y, z] = sunDirection(2026, 6, 21, 13 * 60 + 7, LAT, LON)
    expect(Math.hypot(x, y, z)).toBeCloseTo(1, 9)
    // Scene axes: x = east, y = up, z = south.
    const azFromSouth = Math.atan2(x, z) * DEG
    expect(Math.abs(azFromSouth)).toBeLessThan(1)
    expect(Math.asin(y) * DEG).toBeCloseTo(73.5, 0)
  })

  it('is below the horizon at 05:00', () => {
    const [, y] = sunDirection(2026, 6, 21, 5 * 60, LAT, LON)
    expect(y).toBeLessThan(0)
  })

  it('rises in the east and sets in the west', () => {
    const [xm] = sunDirection(2026, 6, 21, 8 * 60, LAT, LON)
    const [xe] = sunDirection(2026, 6, 21, 18 * 60, LAT, LON)
    expect(xm).toBeGreaterThan(0)
    expect(xe).toBeLessThan(0)
  })
})

describe('bareEarth', () => {
  it('lowers canopy cells to the ground spread in from their open neighbours', () => {
    // 4×1 strip: open ground at 2 m and 4 m, a 16 m canopy between them.
    const out = bareEarth(4, 1, Float32Array.from([2, 16, 16, 4]), Uint8Array.from([0, 1, 1, 0]))
    expect(Array.from(out)).toEqual([2, 2, 4, 4])
  })

  it('leaves heights alone when nothing is canopy', () => {
    const top = Float32Array.from([1, 2, 3, 4])
    expect(Array.from(bareEarth(2, 2, top, new Uint8Array(4)))).toEqual([1, 2, 3, 4])
  })
})
