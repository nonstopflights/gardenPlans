import { describe, expect, it } from 'vitest'
import { filePlanting, filePlants, fileSeeds } from '../../test/store'
import { planItems } from '../../sun/suggest'
import { allSeason, changeBoard, inventory, readBoard, type Source } from './board'

const board = readBoard(filePlanting, fileSeeds)
const basil = { seed: 'basil-genovese', label: 'Basil Genovese' }

describe('season board', () => {
  it('keeps a summer move independent of fall carryover, including in Plan and sun', () => {
    const entry = board.A2.summer[0]
    const from: Source = { bed: 'A2', season: 'summer', index: 0, entry }
    const plan = changeBoard(filePlanting, board, entry, from, { bed: 'A5', season: 'fall' })
    const saved = readBoard(structuredClone(plan), fileSeeds)
    expect(saved.A2.summer).toEqual(board.A2.summer.slice(1))
    expect(saved.A2.fall).toEqual(board.A2.summer)
    expect(saved.A5.fall).toEqual([entry])
    expect(plan.beds.find(b => b.id === 'A5')!.fall.note).toBe('Rest under leaf mulch')
    expect(planItems(plan.beds.find(b => b.id === 'A2'), 'fall', fileSeeds)).toHaveLength(3)
  })

  it('fills only missing seasons and retains notes, original text and other varieties', () => {
    const original = filePlanting.beds.find(b => b.id === 'A5')!
    const plan = allSeason(filePlanting, board, 'A5', basil)
    const saved = readBoard(plan, fileSeeds)
    expect(saved.A5.spring).toEqual([...board.A5.spring, basil])
    expect(saved.A5.summer).toEqual([...board.A5.summer, basil])
    expect(saved.A5.fall).toEqual([basil])
    expect(allSeason(plan, saved, 'A5', basil)).toBe(plan)
    const entry = saved.A5.summer[2]
    const removed = changeBoard(plan, saved, entry, { bed: 'A5', season: 'summer', index: 2, entry })
    expect(removed.beds.find(b => b.id === 'A5')!.summer).toMatchObject(original.summer)
    const fall = changeBoard(plan, saved, basil, { bed: 'A5', season: 'fall', index: 0, entry: basil })
    expect(fall.beds.find(b => b.id === 'A5')!.fall).toEqual(original.fall)
  })

  it('recognizes a partially planted variety without adding it twice', () => {
    const entry = board.A2.summer[0]
    const plan = allSeason(filePlanting, board, 'A2', entry)
    const saved = readBoard(plan, fileSeeds)
    expect(saved.A2.spring).toEqual([...board.A2.spring, entry])
    expect(saved.A2.summer).toEqual(board.A2.summer)
    expect(saved.A2.fall).toEqual(board.A2.fall)
    expect(changeBoard(plan, saved, entry, undefined, { bed: 'A2', season: 'summer' })).toBe(plan)
  })

  it('offers the current library, wishlist and unlinked plants without duplicating linked seeds', () => {
    const plant = { ...filePlants[0], id: 'okra', seed: undefined, name: 'Okra', variety: '' }
    const items = inventory(fileSeeds, [...filePlants, plant])
    expect(items).toContainEqual(basil)
    expect(items).toContainEqual({ plant: 'okra', label: 'Okra' })
    expect(items.filter(i => i.seed === 'tomato-cherokee-purple')).toHaveLength(1)
    expect(items.some(i => i.seed === 'onion-ishikura')).toBe(false)
  })
})
