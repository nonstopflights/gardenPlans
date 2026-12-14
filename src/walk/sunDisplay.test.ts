import { describe, expect, it } from 'vitest'
import { altitudeColor, compassName, formatDuration, hourStepIndex, moveToMonth, noonHeight } from './sunDisplay'
import { dateOf } from './time'

const LAT = 39.93198
const LON = -76.28046

describe('sun display helpers', () => {
  it('colours the swatch by altitude, dark when the sun is down', () => {
    expect(altitudeColor(-3)).toBe('rgb(63, 63, 70)')
    expect(altitudeColor(15)).toBe('rgb(254, 243, 199)')
    expect(altitudeColor(90)).toBe('rgb(194, 65, 12)')
  })

  it('names compass points, wrapping past north', () => {
    expect(compassName(0)).toBe('north')
    expect(compassName(135)).toBe('southeast')
    expect(compassName(350)).toBe('north')
  })

  it('keeps the day when moving month, clamped to the month length', () => {
    expect(dateOf(moveToMonth(6, 21))).toEqual([6, 21])
    expect(dateOf(moveToMonth(9, 31))).toEqual([9, 30])
  })

  it('puts noon highest in June', () => {
    const june = noonHeight(6, LAT, LON)
    expect(june).toBeGreaterThan(noonHeight(3, LAT, LON))
    expect(june).toBeGreaterThan(70)
  })

  it('maps a time to its two-hour step', () => {
    expect(hourStepIndex(4 * 60)).toBe(-1)
    expect(hourStepIndex(6 * 60)).toBe(0)
    expect(hourStepIndex(10 * 60 + 30)).toBe(2)
    expect(hourStepIndex(21 * 60)).toBe(7)
  })

  it('formats durations', () => {
    expect(formatDuration(14.5)).toBe('14h 30m')
  })
})
