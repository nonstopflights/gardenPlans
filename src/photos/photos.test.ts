import { describe, expect, it } from 'vitest'
import type { Photo, Seed } from '../data/types'
import { readRepoJSON } from '../test/repo'
import { photosOf, pickPhoto, seedForPlant, seedsInText, shortDate, stageOf } from './photos'

const seeds = readRepoJSON<Seed[]>('data/seeds.json')
const ids = (text: string) => seedsInText(text, seeds).map(s => s.id)

describe('seedsInText against the real seed library', () => {
  it('finds every crop named in a season slot, in order', () => {
    expect(ids('Tomatoes: Cherokee Purple, Costoluto Genovese, Buratino')).toEqual([
      'tomato-cherokee-purple',
      'tomato-costoluto-genovese-pomodoro',
      'tomato-buratino',
    ])
    expect(ids('Peppers: Shishito, Early Jalapeño, Biquinho, Big Thai')).toEqual([
      'shishito-chile-pepper',
      'jalapeno-pepper-early',
      'biquinho-pepper-yellow',
      'thai-pepper-big-hybrid',
    ])
    expect(ids('Bush beans: Contender, Bolero, Dragon Tongue')).toEqual(['beans-contender', 'beans-bolero', 'beans-dragon-tongue'])
  })

  it('does not let one shared word pull in a second seed', () => {
    expect(ids('Costoluto Genovese')).not.toContain('basil-genovese')
  })

  it('matches plurals and accents', () => {
    expect(ids('Artichokes Green Globe')).toEqual(['artichoke-green-globe-improved'])
    expect(ids('Early Jalapeno')).toEqual(['jalapeno-pepper-early'])
    expect(ids('Limas until frost')).toEqual(['lima-beans-dr-martin'])
  })

  it('ignores generic words, so "Tomatoes until frost" names no seed', () => {
    expect(ids('Tomatoes until frost')).toEqual([])
    expect(ids('Peppers until frost')).toEqual([])
    expect(ids('Perennial herbs')).toEqual([])
  })
})

describe('photos', () => {
  const photos: Photo[] = [
    { id: 'b', file: 'b.jpg', takenOn: '2026-05-01', seed: 'basil-genovese' },
    { id: 'a', file: 'a.jpg', takenOn: '2026-02-10', seed: 'basil-genovese' },
    { id: 'c', file: 'c.jpg', takenOn: '2026-03-01', seed: 'dill-tetra' },
  ] as Photo[]

  it('lists a seed’s photos oldest first and picks the first automatically', () => {
    expect(photosOf('basil-genovese', photos).map(p => p.id)).toEqual(['a', 'b'])
    expect(pickPhoto('basil-genovese', photos, {})).toEqual({ photo: photos[1], picked: false })
  })

  it('uses a picked photo, and falls back when the pick is gone', () => {
    expect(pickPhoto('basil-genovese', photos, { 'basil-genovese': 'c' }).photo?.id).toBe('c')
    expect(pickPhoto('basil-genovese', photos, { 'basil-genovese': 'gone' }).photo?.id).toBe('a')
  })

  it('finds a plant’s seed by id or by name', () => {
    expect(seedForPlant({ seed: 'dill-tetra', name: 'x', variety: '' }, seeds)?.id).toBe('dill-tetra')
    expect(seedForPlant({ name: 'Tomato', variety: 'Cherokee Purple' }, seeds)?.id).toBe('tomato-cherokee-purple')
  })

  it('reads the furthest stage from tray cells', () => {
    expect(stageOf('dill-tetra', [])).toEqual({ stage: 'Planned' })
    const trays = [{ sown: '2026-03-01', cells: [{ seed: 'dill-tetra', state: 'sown' }, { seed: 'dill-tetra', state: 'up' }] }]
    expect(stageOf('dill-tetra', trays as never)).toEqual({ stage: 'Sprouted', since: '2026-03-01' })
  })

  it('formats short dates', () => {
    expect(shortDate('2026-05-10')).toBe('May 10')
  })
})
