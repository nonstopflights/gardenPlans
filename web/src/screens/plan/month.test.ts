import { describe, expect, it } from 'vitest'
import { MONTHS, defaultMonth, monthName, parseMonth, rememberMonth, seasonForMonth, storedMonth } from './month'

describe('defaultMonth', () => {
  it('is the current month inside Mar–Oct', () => {
    expect(defaultMonth(new Date(2027, 6, 1))).toBe(7)
    expect(defaultMonth(new Date(2027, 2, 1))).toBe(3)
    expect(defaultMonth(new Date(2027, 9, 31))).toBe(10)
  })

  it('opens on the coming March outside the season', () => {
    expect(defaultMonth(new Date(2026, 11, 3))).toBe(3)
    expect(defaultMonth(new Date(2026, 10, 20))).toBe(3)
    expect(defaultMonth(new Date(2027, 0, 15))).toBe(3)
    expect(defaultMonth(new Date(2027, 1, 28))).toBe(3)
  })
})

describe('seasonForMonth', () => {
  it('splits Mar–Oct into spring, summer and fall', () => {
    expect([3, 4, 5].map(seasonForMonth)).toEqual(['spring', 'spring', 'spring'])
    expect([6, 7, 8].map(seasonForMonth)).toEqual(['summer', 'summer', 'summer'])
    expect([9, 10].map(seasonForMonth)).toEqual(['fall', 'fall'])
  })
})

describe('parseMonth', () => {
  it('reads 3–10 from the URL and falls back otherwise', () => {
    expect(parseMonth('7', 4)).toBe(7)
    expect(parseMonth('12', 4)).toBe(4)
    expect(parseMonth('x', 4)).toBe(4)
    expect(parseMonth(null, 4)).toBe(4)
  })
})

it('names the months', () => {
  expect(MONTHS).toEqual([3, 4, 5, 6, 7, 8, 9, 10])
  expect(monthName(6)).toBe('June')
  expect(monthName(6, 'short')).toBe('Jun')
})

describe('shared month', () => {
  it('remembers a season month and ignores anything else', () => {
    expect(storedMonth()).toBeNull()
    rememberMonth(7)
    expect(storedMonth()).toBe(7)
    sessionStorage.setItem('garden.month', '12')
    expect(storedMonth()).toBeNull()
  })
})
