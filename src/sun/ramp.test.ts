import { describe, expect, it } from 'vitest'
import { ramp } from './ramp'

describe('ramp', () => {
  it('maps hours to the five sun colours', () => {
    expect(ramp(8.5).fill).toBe('#F59A0B')
    expect(ramp(8.49).fill).toBe('#F2C54A')
    expect(ramp(6.5).fill).toBe('#F2C54A')
    expect(ramp(4.5).fill).toBe('#DCCB8E')
    expect(ramp(2.5).fill).toBe('#64718C')
    expect(ramp(2.4).fill).toBe('#3A4663')
  })

  it('uses white text on the two darkest steps only', () => {
    expect(ramp(2.4).ink).toBe('#FFFFFF')
    expect(ramp(3).ink).toBe('#FFFFFF')
    expect(ramp(4.5).ink).toBe('#1C1C1E')
    expect(ramp(10).ink).toBe('#1C1C1E')
  })
})

describe('sunScale', () => {
  it('blends between the amber stops and turns the ink white at 9.4 h', async () => {
    const { sunScale } = await import('./ramp')
    expect(sunScale(0).fill).toBe('rgb(244, 244, 245)')
    expect(sunScale(8.5).fill).toBe('rgb(245, 158, 11)')
    expect(sunScale(12).fill).toBe('rgb(194, 65, 12)')
    expect(sunScale(9.3).ink).toBe('#1C1C1E')
    expect(sunScale(9.4).ink).toBe('#FFFFFF')
  })
})
