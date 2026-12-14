import { vi } from 'vitest'
import { createGardenStore, type GardenApi, type GardenState, type GardenStore } from '../store/garden'
import { loadStatic } from '../data/static'
import type { Plant, Planting, Seed, Tray } from '../data/types'
import { dataFetch, readRepoJSON } from './repo'

export const filePlants = readRepoJSON<Plant[]>('data/plants.json')
export const filePlanting = readRepoJSON<Planting>('data/planting.json')
export const fileSeeds = readRepoJSON<Seed[]>('data/seeds.json')

/** An API that answers with the repo's data files and accepts every save. */
export function fileApi(): GardenApi {
  return {
    getPlants: vi.fn(async () => structuredClone(filePlants)),
    getPlanting: vi.fn(async () => structuredClone(filePlanting)),
    savePlants: vi.fn(async () => {}),
    savePlanting: vi.fn(async () => {}),
    getSeeds: vi.fn(async () => structuredClone(fileSeeds)),
    getTrays: vi.fn(async () => [] as Tray[]),
    saveTrays: vi.fn(async () => {}),
    saveSeeds: vi.fn(async () => {}),
  }
}

/** A real store, loaded from the repo's data files. */
export async function loadedStore(api: GardenApi = fileApi()): Promise<GardenStore> {
  const store = createGardenStore({ api, loadStatic: () => loadStatic(dataFetch()) })
  await store.load()
  return store
}

/** A store whose state is fixed and whose actions are spies. */
export function fakeStore(patch: Partial<GardenState> = {}) {
  let state: GardenState = {
    static: null,
    plants: [],
    planting: null,
    seeds: [],
    seedsOnServer: true,
    trays: [],
    traysOnServer: true,
    status: { kind: 'saved' },
    online: true,
    canUndo: false,
    canRedo: false,
    ...patch,
  }
  const listeners = new Set<() => void>()
  const store = {
    getState: () => state,
    load: vi.fn(async () => {}),
    refresh: vi.fn(async () => {}),
    editPlants: vi.fn(),
    editPlanting: vi.fn(),
    editTrays: vi.fn(),
    editSeeds: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    subscribe(cb: () => void) {
      listeners.add(cb)
      return () => {
        listeners.delete(cb)
      }
    },
    /** Test-only: replace part of the state and notify. */
    set(next: Partial<GardenState>) {
      state = { ...state, ...next }
      for (const cb of [...listeners]) cb()
    },
  }
  return store satisfies GardenStore
}
