import { describe, expect, it } from 'vitest'
import { sunDirection } from './scene'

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
