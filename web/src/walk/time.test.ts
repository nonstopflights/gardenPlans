import { describe, expect, it } from 'vitest'
import { dateOf, dayOfYear, defaultDay, formatTime } from './time'

describe('walk date and time', () => {
  it('maps day of year to a date in 2027 and back', () => {
    expect(dateOf(1)).toEqual([1, 1])
    expect(dateOf(172)).toEqual([6, 21])
    expect(dateOf(365)).toEqual([12, 31])
    expect(dayOfYear(6, 21)).toBe(172)
  })

  it('opens on today inside Mar–Oct and on the nearer edge month outside it', () => {
    expect(dateOf(defaultDay(new Date(2026, 6, 4)))).toEqual([7, 4])
    expect(dateOf(defaultDay(new Date(2026, 11, 10)))).toEqual([10, 15])
    expect(dateOf(defaultDay(new Date(2026, 0, 10)))).toEqual([3, 15])
  })

  it('formats minutes as a 12-hour clock', () => {
    expect(formatTime(5 * 60)).toBe('5:00 AM')
    expect(formatTime(12 * 60 + 5)).toBe('12:05 PM')
    expect(formatTime(21 * 60)).toBe('9:00 PM')
  })
})
