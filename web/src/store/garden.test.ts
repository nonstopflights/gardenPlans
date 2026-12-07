import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createGardenStore, type GardenApi } from './garden'
import { ApiError } from './api'
import { loadStatic } from '../data/static'
import type { Plant, Planting, Seed, Tray } from '../data/types'
import { dataFetch, readRepoJSON } from '../test/repo'

const filePlants = readRepoJSON<Plant[]>('data/plants.json')
const filePlanting = readRepoJSON<Planting>('data/planting.json')
const fileSeeds = readRepoJSON<Seed[]>('data/seeds.json')

const serverPlants: Plant[] = filePlants.slice(0, 2).map(p => ({ ...p, notes: 'from server' }))
const serverPlanting: Planting = {
  ...filePlanting,
  beds: filePlanting.beds.map(b => (b.id === 'A4' ? { ...b, summer: { crop: 'Server peppers' } } : b)),
}

type Fn<T extends (...a: never[]) => unknown> = ReturnType<typeof vi.fn<T>>

interface FakeApi extends GardenApi {
  getPlants: Fn<GardenApi['getPlants']>
  getPlanting: Fn<GardenApi['getPlanting']>
  savePlants: Fn<GardenApi['savePlants']>
  savePlanting: Fn<GardenApi['savePlanting']>
  getSeeds: Fn<GardenApi['getSeeds']>
  getTrays: Fn<GardenApi['getTrays']>
  saveTrays: Fn<GardenApi['saveTrays']>
  saveSeeds: Fn<GardenApi['saveSeeds']>
}

function fakeApi(): FakeApi {
  return {
    getPlants: vi.fn<GardenApi['getPlants']>(async () => structuredClone(serverPlants)),
    getPlanting: vi.fn<GardenApi['getPlanting']>(async () => structuredClone(serverPlanting)),
    savePlants: vi.fn<GardenApi['savePlants']>(async () => {}),
    savePlanting: vi.fn<GardenApi['savePlanting']>(async () => {}),
    getSeeds: vi.fn<GardenApi['getSeeds']>(async () => structuredClone(fileSeeds)),
    getTrays: vi.fn<GardenApi['getTrays']>(async () => []),
    saveTrays: vi.fn<GardenApi['saveTrays']>(async () => {}),
    saveSeeds: vi.fn<GardenApi['saveSeeds']>(async () => {}),
  }
}

function make(api = fakeApi()) {
  const store = createGardenStore({ api, loadStatic: () => loadStatic(dataFetch()) })
  return { api, store }
}

/** Sets a bed's summer crop. */
const crop = (bed: string, text: string) => (p: Planting): Planting => ({
  ...p,
  beds: p.beds.map(b => (b.id === bed ? { ...b, summer: { crop: text } } : b)),
})
const summerOf = (p: Planting | null, bed: string) => {
  const slot = p!.beds.find(b => b.id === bed)!.summer
  return 'crop' in slot ? slot.crop : 'resting'
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('load', () => {
  it('uses the server plants and plan', async () => {
    const { store } = make()
    await store.load()
    const s = store.getState()
    expect(s.static?.beds).toHaveLength(13)
    expect(s.plants).toEqual(serverPlants)
    expect(s.planting).toEqual(serverPlanting)
    expect(s.online).toBe(true)
    expect(s.status).toEqual({ kind: 'saved' })
    expect(s.canUndo).toBe(false)
  })

  it('starts from data/planting.json when the server has no plan, and the first edit saves it', async () => {
    const { api, store } = make()
    api.getPlanting.mockResolvedValue(null)
    await store.load()
    expect(store.getState().planting).toEqual(filePlanting)
    store.editPlants(ps => ps.map((p, i) => (i === 0 ? { ...p, tray: 3 } : p)))
    await vi.advanceTimersByTimeAsync(700)
    expect(api.savePlants).toHaveBeenCalledTimes(1)
    expect(api.savePlanting).toHaveBeenCalledTimes(1)
    expect(api.savePlanting.mock.calls[0][0]).toEqual(filePlanting)
  })

  it('falls back to the saved files and disables editing when the server is unreachable', async () => {
    const { api, store } = make()
    api.getPlants.mockRejectedValue(new ApiError(0))
    await store.load()
    const s = store.getState()
    expect(s.online).toBe(false)
    expect(s.plants).toEqual(filePlants)
    expect(s.planting).toEqual(filePlanting)
    store.editPlants(() => [])
    store.editPlanting(crop('A4', 'Nope'))
    expect(store.getState().plants).toEqual(filePlants)
    expect(summerOf(store.getState().planting, 'A4')).toBe(summerOf(filePlanting, 'A4'))
    expect(store.getState().canUndo).toBe(false)
  })

  it('re-checks every 30 s while offline and switches to server data when it answers', async () => {
    const { api, store } = make()
    api.getPlants.mockRejectedValue(new ApiError(503))
    await store.load()
    expect(api.getPlants).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(api.getPlants).toHaveBeenCalledTimes(2)
    expect(store.getState().online).toBe(false)
    api.getPlants.mockResolvedValue(structuredClone(serverPlants))
    await vi.advanceTimersByTimeAsync(30_000)
    expect(api.getPlants).toHaveBeenCalledTimes(3)
    const s = store.getState()
    expect(s.online).toBe(true)
    expect(s.plants).toEqual(serverPlants)
    expect(s.planting).toEqual(serverPlanting)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(api.getPlants).toHaveBeenCalledTimes(3)
  })

  it('signs out on 401', async () => {
    const { api, store } = make()
    api.getPlants.mockRejectedValue(new ApiError(401))
    await store.load()
    expect(store.getState().status).toEqual({ kind: 'signed-out' })
  })
})

describe('autosave', () => {
  it('saves 700 ms after an edit', async () => {
    const { api, store } = make()
    await store.load()
    let release!: () => void
    api.savePlanting.mockImplementation(() => new Promise<void>(r => { release = r }))
    store.editPlanting(crop('A4', 'Tomatoes'))
    expect(summerOf(store.getState().planting, 'A4')).toBe('Tomatoes')
    await vi.advanceTimersByTimeAsync(699)
    expect(api.savePlanting).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(api.savePlanting).toHaveBeenCalledTimes(1)
    expect(summerOf(api.savePlanting.mock.calls[0][0], 'A4')).toBe('Tomatoes')
    expect(api.savePlants).not.toHaveBeenCalled()
    expect(store.getState().status).toEqual({ kind: 'saving' })
    release()
    await vi.advanceTimersByTimeAsync(0)
    expect(store.getState().status).toEqual({ kind: 'saved' })
  })

  it('debounces edits 200 ms apart into one save', async () => {
    const { api, store } = make()
    await store.load()
    store.editPlanting(crop('A4', 'a'))
    await vi.advanceTimersByTimeAsync(200)
    store.editPlanting(crop('A4', 'ab'))
    await vi.advanceTimersByTimeAsync(200)
    store.editPlanting(crop('A4', 'abc'))
    await vi.advanceTimersByTimeAsync(700)
    expect(api.savePlanting).toHaveBeenCalledTimes(1)
    expect(summerOf(api.savePlanting.mock.calls[0][0], 'A4')).toBe('abc')
  })

  it('does not send an invalid edit', async () => {
    const { api, store } = make()
    await store.load()
    store.editPlanting(crop('A4', ''))
    await vi.advanceTimersByTimeAsync(700)
    expect(store.getState().status).toEqual({ kind: 'invalid', message: 'A4 summer: give a crop or mark it empty this season' })
    expect(api.savePlanting).not.toHaveBeenCalled()
    expect(api.savePlants).not.toHaveBeenCalled()
  })

  it('keeps the draft and retries every 30 s when the save fails', async () => {
    const { api, store } = make()
    await store.load()
    api.savePlanting.mockRejectedValueOnce(new ApiError(503))
    store.editPlanting(crop('A4', 'Tomatoes'))
    await vi.advanceTimersByTimeAsync(700)
    expect(store.getState().status).toEqual({ kind: 'offline' })
    expect(summerOf(store.getState().planting, 'A4')).toBe('Tomatoes')
    await vi.advanceTimersByTimeAsync(29_999)
    expect(api.savePlanting).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(api.savePlanting).toHaveBeenCalledTimes(2)
    expect(summerOf(api.savePlanting.mock.calls[1][0], 'A4')).toBe('Tomatoes')
    expect(store.getState().status).toEqual({ kind: 'saved' })
    expect(summerOf(store.getState().planting, 'A4')).toBe('Tomatoes')
  })

  it('treats a non-JSON answer the same as a failed save', async () => {
    const { api, store } = make()
    await store.load()
    api.savePlants.mockRejectedValueOnce(new ApiError(502))
    store.editPlants(ps => ps.map((p, i) => (i === 0 ? { ...p, tray: 9 } : p)))
    await vi.advanceTimersByTimeAsync(700)
    expect(store.getState().status).toEqual({ kind: 'offline' })
    expect(store.getState().plants[0].tray).toBe(9)
  })

  it('holds the draft through a 401 and saves it after the next successful load', async () => {
    const { api, store } = make()
    await store.load()
    api.savePlanting.mockRejectedValueOnce(new ApiError(401))
    store.editPlanting(crop('A4', 'Tomatoes'))
    await vi.advanceTimersByTimeAsync(700)
    expect(store.getState().status).toEqual({ kind: 'signed-out' })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(api.savePlanting).toHaveBeenCalledTimes(1)
    await store.load()
    await vi.advanceTimersByTimeAsync(0)
    expect(api.savePlanting).toHaveBeenCalledTimes(2)
    expect(summerOf(api.savePlanting.mock.calls[1][0], 'A4')).toBe('Tomatoes')
    expect(summerOf(store.getState().planting, 'A4')).toBe('Tomatoes')
    expect(store.getState().status).toEqual({ kind: 'saved' })
  })
})

describe('refresh', () => {
  it('reloads from the server when nothing is pending', async () => {
    const { api, store } = make()
    await store.load()
    api.getPlanting.mockResolvedValue(crop('B1', 'Edited elsewhere')(structuredClone(serverPlanting)))
    await store.refresh()
    expect(summerOf(store.getState().planting, 'B1')).toBe('Edited elsewhere')
    expect(api.savePlanting).not.toHaveBeenCalled()
  })

  it('saves a pending edit instead of overwriting it', async () => {
    const { api, store } = make()
    await store.load()
    api.getPlanting.mockResolvedValue(crop('A4', 'Edited elsewhere')(structuredClone(serverPlanting)))
    store.editPlanting(crop('A4', 'Mine'))
    await store.refresh()
    await vi.advanceTimersByTimeAsync(0)
    expect(api.savePlanting).toHaveBeenCalledTimes(1)
    expect(summerOf(api.savePlanting.mock.calls[0][0], 'A4')).toBe('Mine')
    expect(summerOf(store.getState().planting, 'A4')).toBe('Mine')
    await vi.advanceTimersByTimeAsync(700)
    expect(api.savePlanting).toHaveBeenCalledTimes(1)
  })
})

describe('undo and redo', () => {
  it('undoes, redoes and saves the restored state', async () => {
    const { api, store } = make()
    await store.load()
    store.editPlanting(crop('A4', 'first'))
    store.editPlanting(crop('A4', 'second'))
    expect(store.getState().canUndo).toBe(true)
    store.undo()
    expect(summerOf(store.getState().planting, 'A4')).toBe('first')
    expect(store.getState().canRedo).toBe(true)
    await vi.advanceTimersByTimeAsync(700)
    expect(api.savePlanting).toHaveBeenCalledTimes(1)
    expect(summerOf(api.savePlanting.mock.calls[0][0], 'A4')).toBe('first')
    store.redo()
    expect(summerOf(store.getState().planting, 'A4')).toBe('second')
    expect(store.getState().canRedo).toBe(false)
    await vi.advanceTimersByTimeAsync(700)
    expect(api.savePlanting).toHaveBeenCalledTimes(2)
    expect(summerOf(api.savePlanting.mock.calls[1][0], 'A4')).toBe('second')
  })

  it('undoes plant edits and plan edits in one history', async () => {
    const { store } = make()
    await store.load()
    store.editPlants(ps => ps.slice(1))
    store.editPlanting(crop('A4', 'x'))
    store.undo()
    expect(summerOf(store.getState().planting, 'A4')).toBe('Server peppers')
    expect(store.getState().plants).toHaveLength(1)
    store.undo()
    expect(store.getState().plants).toEqual(serverPlants)
    expect(store.getState().canUndo).toBe(false)
  })

  it('clears redo on a new edit', async () => {
    const { store } = make()
    await store.load()
    store.editPlanting(crop('A4', 'a'))
    store.editPlanting(crop('A4', 'b'))
    store.undo()
    store.editPlanting(crop('A4', 'c'))
    expect(store.getState().canRedo).toBe(false)
    store.redo()
    expect(summerOf(store.getState().planting, 'A4')).toBe('c')
  })

  it('keeps 100 undo steps', async () => {
    const { store } = make()
    await store.load()
    for (let i = 1; i <= 101; i++) store.editPlanting(crop('A4', `v${i}`))
    let steps = 0
    while (store.getState().canUndo) {
      store.undo()
      steps++
    }
    expect(steps).toBe(100)
    expect(summerOf(store.getState().planting, 'A4')).toBe('v1')
  })
})

describe('subscribe', () => {
  it('notifies on change and stops after unsubscribe', async () => {
    const { store } = make()
    const cb = vi.fn()
    const off = store.subscribe(cb)
    await store.load()
    expect(cb).toHaveBeenCalled()
    const n = cb.mock.calls.length
    const before = store.getState()
    off()
    store.editPlanting(crop('A4', 'z'))
    expect(cb.mock.calls.length).toBe(n)
    expect(store.getState()).not.toBe(before)
  })
})

describe('a failed reload after sign-out', () => {
  it('keeps the draft and saves it once the server answers', async () => {
    const { api, store } = make()
    await store.load()
    api.savePlanting.mockRejectedValueOnce(new ApiError(401))
    store.editPlanting(crop('A4', 'Tomatoes'))
    await vi.advanceTimersByTimeAsync(700)
    expect(store.getState().status).toEqual({ kind: 'signed-out' })
    api.getPlants.mockRejectedValueOnce(new ApiError(0))
    await store.load()
    expect(store.getState().status).toEqual({ kind: 'offline' })
    expect(summerOf(store.getState().planting, 'A4')).toBe('Tomatoes')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(api.savePlanting).toHaveBeenCalledTimes(2)
    expect(summerOf(api.savePlanting.mock.calls[1][0], 'A4')).toBe('Tomatoes')
    expect(store.getState().status).toEqual({ kind: 'saved' })
  })
})

describe('trays', () => {
  const seed = fileSeeds.find(x => x.status === 'current')!.id
  const tray: Tray = { id: 'tray-a', name: 'Tray A', sown: '2027-03-01', rows: 2, cols: 3, cells: [] }

  it('loads seeds and trays and saves tray edits with undo', async () => {
    const { api, store } = make()
    await store.load()
    expect(store.getState().seeds).toHaveLength(fileSeeds.length)
    expect(store.getState().traysOnServer).toBe(true)
    store.editTrays(() => [tray])
    store.editTrays(ts => ts.map(t => ({ ...t, cells: [{ cell: 0, seed, state: 'sown' as const }] })))
    await vi.advanceTimersByTimeAsync(700)
    expect(api.saveTrays).toHaveBeenCalledTimes(1)
    expect(api.saveTrays.mock.calls[0][0][0].cells).toHaveLength(1)
    expect(api.savePlants).not.toHaveBeenCalled()
    store.undo()
    expect(store.getState().trays[0].cells).toEqual([])
    await vi.advanceTimersByTimeAsync(700)
    expect(api.saveTrays).toHaveBeenCalledTimes(2)
    expect(store.getState().status).toEqual({ kind: 'saved' })
  })

  it('holds an invalid tray back from the server', async () => {
    const { api, store } = make()
    await store.load()
    store.editTrays(() => [{ ...tray, cells: [{ cell: 9, seed, state: 'sown' }] }])
    await vi.advanceTimersByTimeAsync(700)
    expect(api.saveTrays).not.toHaveBeenCalled()
    expect(store.getState().status).toMatchObject({ kind: 'invalid', message: expect.stringContaining('cell 9') })
  })

  it('keeps trays read-only when the server has no tray functions', async () => {
    const { api, store } = make()
    api.getTrays.mockResolvedValue(null)
    api.getSeeds.mockResolvedValue(null)
    await store.load()
    expect(store.getState().traysOnServer).toBe(false)
    expect(store.getState().seeds).toHaveLength(fileSeeds.length)
    store.editTrays(() => [tray])
    expect(store.getState().trays).toEqual([])
    expect(store.getState().canUndo).toBe(false)
  })
})
