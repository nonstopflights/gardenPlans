import { describe, expect, it } from 'vitest'
import { loadStatic } from './static'
import { dataFetch, readRepoJSON } from '../test/repo'

describe('loadStatic', () => {
  it('loads the contract files named in the manifest', async () => {
    const d = await loadStatic(dataFetch())
    expect(d.beds.map(b => b.id)).toEqual(['A1', 'R', 'A2', 'A3', 'A4', 'A5', 'A6', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6'])
    expect(d.beds.find(b => b.id === 'R')!.d).toBe(1.15)
    expect(d.direction.A4['6'].tot).toBeCloseTo(9.32, 1)
    expect(d.direction.A4['6'].bins).toHaveLength(5)
    expect(d.planting.year).toBe(2027)
    expect(d.site.frost).toEqual({ lastSpring: '04-28', firstFall: '10-11' })
  })

  it('keys monthly sun hours by month number', async () => {
    const d = await loadStatic(dataFetch())
    expect(Object.keys(d.monthly.A1)).toEqual(['3', '4', '5', '6', '7', '8', '9', '10'])
    expect(d.monthly.A1['3']).toBe(7)
    expect(d.monthly.A1['10']).toBe(4.87)
  })

  it('refuses a manifest from another major contract version', async () => {
    const manifest = readRepoJSON<{ contractVersion: string }>('data/manifest.json')
    const fetchFn = dataFetch({ 'manifest.json': { ...manifest, contractVersion: '2.0.0' } })
    await expect(loadStatic(fetchFn)).rejects.toThrow('manifest')
  })
})
