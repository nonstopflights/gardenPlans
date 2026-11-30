import { describe, expect, it } from 'vitest'
import type { Planting, Seed, Site } from '../data/types'
import { readRepoJSON } from '../test/repo'
import {
  bandOf,
  cropShadeFor,
  daysToMaturity,
  fitHours,
  planItems,
  seedLabel,
  statusText,
  suggest,
  worstFit,
  type CropShade,
  type SunNeeds,
} from './suggest'

const needs = readRepoJSON<SunNeeds>('data/sun_needs.json')
const seeds = readRepoJSON<Seed[]>('data/seeds.json')
const planting = readRepoJSON<Planting>('data/planting.json')
const site = readRepoJSON<Site>('data/site.json')
const shade = readRepoJSON<CropShade>('data/cropshade.json')
const results = readRepoJSON<Record<string, { monthly: number[] }>>('data/bed_results.json')
const hoursOf = (bed: string) => (m: number) => results[bed].monthly[m - 3]
const bed = (id: string) => planting.beds.find(b => b.id === id)

describe('fitHours', () => {
  it('is short under the minimum, over the ceiling, ok between', () => {
    expect(fitHours(needs, 'tomato', 6)).toMatchObject({ kind: 'short', by: 2 })
    expect(fitHours(needs, 'lettuce', 9)).toMatchObject({ kind: 'over', by: 1.5 })
    expect(fitHours(needs, 'brassica', 6)).toMatchObject({ kind: 'ok', by: 2 })
    expect(fitHours(needs, 'onion', 6).kind).toBe('none')
    expect(fitHours(needs, null, 6).kind).toBe('none')
  })

  it('picks the worst fit among a bed’s crops', () => {
    expect(worstFit([fitHours(needs, 'tomato', 9), fitHours(needs, 'lettuce', 9)]).kind).toBe('over')
    expect(worstFit([]).kind).toBe('none')
    expect(statusText(fitHours(needs, 'tomato', 6.6))).toBe('Short 1.4 h')
  })
})

describe('planItems', () => {
  it('reads a grouped slot, with seed heights and families', () => {
    const items = planItems(bed('A2'), 'summer', seeds)
    expect(items.map(i => i.name)).toEqual(['Cherokee Purple', 'Costoluto Genovese', 'Buratino'])
    expect(items.every(i => i.family === 'tomato' && i.height === 'tall')).toBe(true)
  })

  it('puts edge plantings short and drops notes', () => {
    const items = planItems(bed('A1'), 'spring', seeds)
    expect(items.map(i => [i.name, i.height])).toEqual([
      ['Tomatillos', 'medium'],
      ['Dwarf dill', 'short'],
    ])
  })

  it('carries “until frost” on from the season before', () => {
    expect(planItems(bed('B3'), 'fall', seeds).map(i => i.name)).toEqual(
      planItems(bed('B3'), 'summer', seeds).map(i => i.name),
    )
    expect(planItems(bed('A6'), 'fall', seeds)).toEqual([])
  })
})

describe('suggest', () => {
  it('reads days to maturity from the packet notes, taking the top of a range', () => {
    expect(daysToMaturity(seeds.find(s => s.variety === 'Cherokee Purple')!)).toBe(80)
    expect(daysToMaturity(seeds.find(s => s.name === 'Lettuce mesclun')!)).toBe(45)
  })

  it('never offers warm crops before the frost is past or too late to ripen', () => {
    const april = suggest({ month: 4, hours: hoursOf('A4'), seeds, needs, frost: site.frost })
    expect(april.some(s => ['tomato', 'pepper', 'bean'].includes(s.family))).toBe(false)
    const sept = suggest({ month: 9, hours: hoursOf('A4'), seeds, needs, frost: site.frost })
    expect(sept.some(s => ['tomato', 'pepper', 'bean'].includes(s.family))).toBe(false)
  })

  it('offers sunny-bed summer crops, one per family, best margin first, at most three', () => {
    const june = suggest({ month: 6, hours: hoursOf('A4'), seeds, needs, frost: site.frost })
    expect(june.length).toBeGreaterThan(0)
    expect(june.length).toBeLessThanOrEqual(3)
    expect(new Set(june.map(s => s.family)).size).toBe(june.length)
    for (let i = 1; i < june.length; i++) expect(june[i - 1].margin).toBeGreaterThanOrEqual(june[i].margin)
    expect(june.every(s => s.avg >= s.need.min && (s.need.max === undefined || s.avg <= s.need.max))).toBe(true)
  })

  it('prefers a packet on the shelf over a wish-list one', () => {
    const fake: Seed[] = [
      { id: 'a', name: 'Kale', variety: 'Want', family: 'brassica', status: 'want', notes: '50 days' },
      { id: 'b', name: 'Kale', variety: 'Have', family: 'brassica', status: 'current', notes: '50 days' },
    ]
    const [s] = suggest({ month: 4, hours: () => 6, seeds: fake, needs, frost: site.frost })
    expect(s.seed.id).toBe('b')
    expect(s.have).toBe(true)
  })

  it('gives a ready date from the mid-month sowing', () => {
    const fake: Seed[] = [{ id: 'k', name: 'Kale', variety: '', family: 'brassica', status: 'current', notes: '60 days' }]
    const [s] = suggest({ month: 4, hours: () => 6, seeds: fake, needs, frost: site.frost })
    expect(s.ready).toEqual({ month: 6, day: 14 })
  })
})

describe('helpers', () => {
  it('labels packets without repeating the variety', () => {
    expect(seedLabel(seeds.find(s => s.variety === 'Shishito')!)).toBe('Shishito Chile Pepper')
    expect(seedLabel(seeds.find(s => s.variety === 'Cherokee Purple')!)).toBe('Tomato Cherokee Purple')
  })

  it('bands tall north, short south', () => {
    expect([bandOf('tall'), bandOf('medium'), bandOf('short')]).toEqual([0, 1, 2])
  })

  it('lists crop shade received and cast', () => {
    const a3 = cropShadeFor(shade, 6, 'A3')
    expect(a3.received[0]).toEqual({ bed: 'B2', hours: 1.72 })
    const b2 = cropShadeFor(shade, 6, 'B2')
    expect(b2.cast.map(c => c.bed)).toContain('A3')
    expect(cropShadeFor(shade, 7, 'A3')).toEqual({ received: [], cast: [] })
  })
})
