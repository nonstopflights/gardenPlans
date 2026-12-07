import { describe, expect, it } from 'vitest'
import { isBlank, isDate, validatePlanting, validatePlants, validateTrays } from './validate'
import type { BedPlan, Plant, Planting, Season, Slot, Tray } from './types'
import { readRepoJSON } from '../test/repo'

const beds = ['A1', 'R', 'A2', 'A3', 'A4', 'A5', 'A6', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6']

function p(over: Partial<Plant> = {}): Plant {
  return {
    id: 'kale', name: 'Kale', variety: '', family: 'brassica', tray: 1, height: 'short',
    seedsReady: true, bed: 'A3', season: 'fall', ...over,
  }
}

function fullPlan(): Planting {
  return {
    year: 2027,
    seasons: ['spring', 'summer', 'fall'],
    beds: beds.map((id): BedPlan => ({
      id, height: 'short', spring: { crop: 'Peas' }, summer: { crop: 'Beans' }, fall: { resting: true },
    })),
  }
}

function planWith(bed: string, season: Season, slot: Slot): Planting {
  const plan = fullPlan()
  plan.beds = plan.beds.map(b => (b.id === bed ? { ...b, [season]: slot } : b))
  return plan
}

function planWithout(bed: string): Planting {
  const plan = fullPlan()
  plan.beds = plan.beds.filter(b => b.id !== bed)
  return plan
}

describe('isBlank', () => {
  it('treats undefined, empty and whitespace as blank', () => {
    expect(isBlank(undefined)).toBe(true)
    expect(isBlank('')).toBe(true)
    expect(isBlank('   ')).toBe(true)
    expect(isBlank(' Kale ')).toBe(false)
  })
})

describe('validatePlants', () => {
  it('passes a good plant', () => {
    expect(validatePlants([p()], beds)).toEqual([])
  })

  it('rejects an id that is not lower-case letters, digits and dashes', () => {
    expect(validatePlants([p({ id: 'Kale_1' })], beds)).toEqual(['Plant id "Kale_1" must be lower-case letters, digits and dashes'])
    expect(validatePlants([p({ id: '' })], beds)).toEqual(['Plant id "" must be lower-case letters, digits and dashes'])
  })

  it('rejects duplicate ids', () => {
    expect(validatePlants([p({ id: 'a' }), p({ id: 'a' })], beds)).toContain('Two plants share the id a')
  })

  it('rejects a blank name, whitespace included', () => {
    expect(validatePlants([p({ id: 'x', name: '   ' })], beds)).toContain('A plant (x) has no name')
    expect(validatePlants([p({ id: 'x', name: '' })], beds)).toContain('A plant (x) has no name')
  })

  it('rejects a tray below 1 and allows no tray', () => {
    expect(validatePlants([p({ name: 'Kale', variety: '', tray: 0 })], beds)).toContain('Kale: tray must be 1 or more')
    expect(validatePlants([p({ tray: null })], beds)).toEqual([])
  })

  it('rejects an unknown bed, labelled with name and variety', () => {
    expect(validatePlants([p({ name: 'Kale', variety: 'Red', bed: 'Z9' })], beds)).toContain('Kale Red is in unknown bed Z9')
  })

  it('reports every problem in rule order, plant by plant', () => {
    expect(validatePlants([p({ id: 'B', name: ' ', tray: 0, bed: 'Q' }), p({ id: 'B' })], beds)).toEqual([
      'Plant id "B" must be lower-case letters, digits and dashes',
      'A plant (B) has no name',
      ' : tray must be 1 or more',
      '  is in unknown bed Q',
      'Plant id "B" must be lower-case letters, digits and dashes',
      'Two plants share the id B',
    ])
  })
})

describe('validatePlanting', () => {
  it('passes a full plan', () => {
    expect(validatePlanting(fullPlan(), beds)).toEqual([])
  })

  it('rejects a blank crop that is not resting', () => {
    expect(validatePlanting(planWith('A4', 'summer', { crop: '  ' }), beds)).toContain('A4 summer: give a crop or mark it empty this season')
    expect(validatePlanting(planWith('A4', 'summer', { crop: '' }), beds)).toEqual(['A4 summer: give a crop or mark it empty this season'])
  })

  it('allows a resting slot with no crop', () => {
    expect(validatePlanting(planWith('A4', 'spring', { resting: true, note: 'cover crop' }), beds)).toEqual([])
  })

  it('rejects a missing bed', () => {
    expect(validatePlanting(planWithout('B6'), beds)).toContain('No season plan for B6')
  })

  it('rejects an unknown bed', () => {
    const plan = fullPlan()
    plan.beds.push({ ...plan.beds[0], id: 'Z9' })
    expect(validatePlanting(plan, beds)).toEqual(['The season plan has unknown bed Z9'])
  })

  it('rejects a bed listed twice', () => {
    const plan = fullPlan()
    plan.beds.push({ ...plan.beds[0] })
    expect(validatePlanting(plan, beds)).toEqual(['The season plan lists A1 twice'])
  })

  it('orders plan beds before missing beds, seasons spring to fall', () => {
    const plan = planWithout('B6')
    plan.beds = plan.beds.map(b => (b.id === 'A2' ? { ...b, fall: { crop: '' }, spring: { crop: ' ' } } : b))
    expect(validatePlanting(plan, beds)).toEqual([
      'A2 spring: give a crop or mark it empty this season',
      'A2 fall: give a crop or mark it empty this season',
      'No season plan for B6',
    ])
  })
})

describe('the repository data', () => {
  it('validates clean', () => {
    const bedIds = readRepoJSON<{ id: string }[]>('data/beds.json').map(b => b.id)
    expect(validatePlants(readRepoJSON<Plant[]>('data/plants.json'), bedIds)).toEqual([])
    expect(validatePlanting(readRepoJSON<Planting>('data/planting.json'), bedIds)).toEqual([])
  })
})

describe('validateTrays', () => {
  const ok: Tray = {
    id: 'tray-a',
    name: 'Tray A',
    sown: '2027-03-01',
    rows: 2,
    cols: 2,
    cells: [
      { cell: 0, seed: 'tomato-a', state: 'up' },
      { cell: 3, seed: 'tomato-a', state: 'sown' },
    ],
  }

  it('accepts a good tray, and any seed when the library is empty', () => {
    expect(validateTrays([ok], ['tomato-a'])).toEqual([])
    expect(validateTrays([ok], [])).toEqual([])
  })

  it('checks dates', () => {
    expect(isDate('2027-02-28')).toBe(true)
    expect(isDate('2027-02-29')).toBe(false)
    expect(isDate('2027-2-1')).toBe(false)
  })

  it('reports each problem', () => {
    const bad: Tray = {
      ...ok,
      id: 'Tray A',
      name: ' ',
      sown: '2027-13-01',
      cells: [
        { cell: 4, seed: 'tomato-a', state: 'up' },
        { cell: 1, seed: 'nope', state: 'sown' },
        { cell: 1, seed: 'tomato-a', state: 'gone' as never },
      ],
    }
    expect(validateTrays([bad, { ...ok, id: 'Tray A' }], ['tomato-a'])).toEqual([
      'Tray id "Tray A" must be lower-case letters, digits and dashes',
      'A tray (Tray A) has no name',
      'Tray A: sown date must be a real date, YYYY-MM-DD',
      'Tray A: cell 4 is outside the 2 × 2 tray',
      'Tray A: cell 1 has unknown seed nope',
      'Tray A: cell 1 is listed twice',
      'Tray A: cell 1 has unknown state gone',
      'Tray id "Tray A" must be lower-case letters, digits and dashes',
      'Two trays share the id Tray A',
    ])
  })

  it('stops at a bad size', () => {
    expect(validateTrays([{ ...ok, rows: 0 }], [])).toEqual(['Tray A: rows and columns must be whole numbers from 1 to 24'])
  })
})
