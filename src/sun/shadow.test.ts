import { describe, expect, it } from 'vitest'
import { dailyHours, makeModel } from './shadow'
import { readRepoJSON } from '../test/repo'
import type { Bed, MonthSun } from '../data/types'

// Bed frame → east/north, as in scripts/sun/compute.js (u bearing 133°, v bearing 43°).
const th = (133 * Math.PI) / 180
const en = (u: number, v: number): [number, number] => [
  u * Math.sin(th) + v * Math.sin(th - Math.PI / 2),
  u * Math.cos(th) + v * Math.cos(th - Math.PI / 2),
]

describe('shadow model', () => {
  it('gives bed A4 about the June sun the data says it gets', () => {
    const model = makeModel(readRepoJSON('data/dsm.json'))
    const a4 = readRepoJSON<Bed[]>('data/beds.json').find(b => b.id === 'A4')!
    const direction = readRepoJSON<Record<string, Record<string, MonthSun>>>('data/direction.json')
    const r = dailyHours(model, [[...en(a4.u, a4.v), 0.5]], 2026, 6, 21)
    expect(r.hours).toHaveLength(1)
    expect(Math.abs(r.hours[0] - direction.A4['6'].tot)).toBeLessThan(0.25)
  })

  it('returns plain numbers', () => {
    const model = makeModel(readRepoJSON('data/dsm.json'))
    const r = dailyHours(model, [[0, 0, 0.5], [1, 1, 0.5]], 2026, 3, 15, 15)
    expect(Array.isArray(r.hours)).toBe(true)
    expect(r.hours).toHaveLength(2)
  })
})
