import { expect, it } from 'vitest'
import { filePlants } from '../test/store'
import { encodePlant, decodePlant, progress, validCounts } from './activity'
const entry = { sown: 12, up: 8, failed: 2, out: 0, date: '2026-03-01', text: 'First sprouts' }
it('keeps independent activity and packet identity with the original plant RPC', () => {
  const plant = { ...filePlants[0]!, notes: 'Original\nnotes', activity: [entry] }
  const wire = encodePlant(plant)
  delete wire.seed
  expect(decodePlant(wire)).toEqual(plant)
  expect(progress(plant)).toMatchObject({ stage: 'Sprouted', waiting: 2, attention: 'Review losses' })
  expect(progress({ ...plant, activity: [] })).toMatchObject({ stage: 'Planned' })
  expect(progress({ ...plant, activity: [{ ...entry, up: 10, out: 10 }] }).stage).toBe('In bed')
  expect(validCounts({ ...entry, up: 11 })).toBe(false)
  expect(validCounts({ ...entry, out: 9 })).toBe(false)
})
it('leaves unrecognized notes alone', () => {
  const p = { ...filePlants[0]!, notes: 'hello\n\n[garden-activity-v1] invalid' }
  expect(decodePlant(p)).toEqual(p)
})
