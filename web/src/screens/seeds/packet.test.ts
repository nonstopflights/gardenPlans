import { describe, expect, it } from 'vitest'
import type { Planting, Seed } from '../../data/types'
import { findDuplicate, notesFor, parsePacket } from './packet'
import { sunFit, sunNeed } from './sunFit'

describe('parsePacket', () => {
  it('reads a shop page for a tomato', () => {
    const f = parsePacket(
      'Tomato, Cherokee Purple\nBaker Creek Heirloom Seeds\n80 days. Indeterminate. An old Tennessee heirloom.\nStart indoors 6-8 weeks before last frost.\nSpacing: 24"\nSow 1/4" deep. Full sun.',
    )
    expect(f).toEqual({
      name: 'Tomato',
      variety: 'Cherokee Purple',
      family: 'tomato',
      height: 'tall',
      days: 80,
      source: 'Baker Creek Heirloom Seeds',
      spacing: '24 in',
      depth: '1/4 in',
      startIndoors: '6-8 weeks before last frost',
      sun: 'full',
    })
  })

  it('takes the variety off a "Variety Crop" title and the seller off the end', () => {
    const f = parsePacket("Jimmy Nardello Sweet Italian Frying Pepper - Johnny's Selected Seeds\nDays to maturity: 75\nPlant spacing 12-18 inches")
    expect(f).toMatchObject({ name: 'Pepper', variety: 'Jimmy Nardello Sweet Italian Frying', family: 'pepper', height: 'medium', days: 75, source: "Johnny's Selected Seeds", spacing: '12-18 in' })
  })

  it('uses bush and pole to set the height', () => {
    expect(parsePacket('Provider Bush Bean\n50 days').height).toBe('short')
    expect(parsePacket('Kentucky Wonder Pole Bean').height).toBe('tall')
    expect(parsePacket('Celebrity Determinate Tomato').height).toBe('medium')
  })

  it('names crops without a fixed name by their word', () => {
    expect(parsePacket('Lacinato Kale')).toMatchObject({ name: 'Kale', variety: 'Lacinato', family: 'brassica' })
    expect(parsePacket('Genovese Basil\npart sun')).toMatchObject({ name: 'Basil', variety: 'Genovese', family: 'herb', sun: 'part' })
  })

  it('keeps unknown crops whole as the name', () => {
    expect(parsePacket('Mystery Gourd')).toMatchObject({ name: 'Mystery Gourd', variety: '', family: 'other' })
  })
})

describe('notesFor', () => {
  it('writes notes the way the library reads', () => {
    expect(notesFor({ name: 'Tomato', variety: 'X', family: 'tomato', source: 'Baker Creek Heirloom Seeds', days: 80 })).toBe('Source: Baker Creek Heirloom Seeds; 80 days to maturity.')
    expect(notesFor({ name: 'Tomato', variety: 'X', family: 'tomato' })).toBe('')
  })
})

describe('findDuplicate', () => {
  const seeds: Seed[] = [
    { id: 'tomato-cherokee-purple', name: 'Tomato', variety: 'Cherokee Purple', family: 'tomato', status: 'current' },
    { id: 'zucchini', name: 'Zucchini', variety: '', family: 'squash', status: 'want' },
  ]
  it('matches a variety ignoring case and punctuation', () => {
    expect(findDuplicate(seeds, { name: 'Tomato', variety: 'cherokee-purple' })?.id).toBe('tomato-cherokee-purple')
    expect(findDuplicate(seeds, { name: 'Zucchini', variety: '' })?.id).toBe('zucchini')
    expect(findDuplicate(seeds, { name: 'Tomato', variety: 'Brandywine' })).toBeUndefined()
  })
})

describe('sunFit', () => {
  const planting: Planting = {
    year: 2027,
    seasons: ['spring', 'summer', 'fall'],
    beds: [
      { id: 'A1', height: 'tall', spring: { resting: true }, summer: { resting: true }, fall: { resting: true } },
      { id: 'A2', height: 'tall', spring: { resting: true }, summer: { resting: true }, fall: { resting: true } },
      { id: 'R', height: 'short', spring: { resting: true }, summer: { resting: true }, fall: { resting: true } },
    ],
  }
  const monthly = { A1: { '6': 6, '7': 7, '8': 6.5 }, A2: { '6': 9, '7': 9, '8': 8.1 }, R: { '6': 5, '7': 5, '8': 5 } }

  it('wants eight hours for tall crops, six for the rest, four in part sun', () => {
    expect([sunNeed('tall', undefined), sunNeed('short', 'full'), sunNeed('tall', 'part')]).toEqual([8, 6, 4])
  })

  it('lists beds of the same height, sunniest first', () => {
    expect(sunFit('tall', 'full', monthly, planting)).toEqual({
      need: 8,
      beds: [
        { id: 'A2', hours: 8.7, fits: true },
        { id: 'A1', hours: 6.5, fits: false },
      ],
    })
    expect(sunFit(undefined, undefined, monthly, planting).beds.map(b => b.id)).toEqual(['A2', 'A1', 'R'])
  })
})
