import type { Plant, Planting, Seed, StaticData, Tray } from '../data/types'
import { validatePlanting, validatePlants, validateSeeds, validateTrays } from '../data/validate'
import { ApiError, type Api } from './api'

export const PLAN_YEAR = 2027
export const AUTOSAVE_MS = 700
export const RETRY_MS = 30_000
export const UNDO_DEPTH = 100

export type GardenApi = Api

export type SaveStatus =
  | { kind: 'saved' }
  | { kind: 'saving' }
  | { kind: 'invalid'; message: string }
  | { kind: 'offline' }
  | { kind: 'signed-out' }

export interface GardenState {
  static: StaticData | null
  plants: Plant[]
  planting: Planting | null
  /** The seed library. */
  seeds: Seed[]
  /** False until the server has garden_seeds (db/002): the library is then read-only. */
  seedsOnServer: boolean
  trays: Tray[]
  /** False until the server has garden_trays (db/003_trays.sql): trays are then read-only. */
  traysOnServer: boolean
  status: SaveStatus
  /** False while the server can't be reached: data comes from data/*.json and editing is off. */
  online: boolean
  canUndo: boolean
  canRedo: boolean
}

export interface GardenStore {
  getState(): GardenState
  load(): Promise<void>
  refresh(): Promise<void>
  editPlants(fn: (p: Plant[]) => Plant[]): void
  editPlanting(fn: (p: Planting) => Planting): void
  editTrays(fn: (t: Tray[]) => Tray[]): void
  editSeeds(fn: (s: Seed[]) => Seed[]): void
  undo(): void
  redo(): void
  subscribe(cb: () => void): () => void
}

type TimerId = ReturnType<typeof setTimeout>

export interface GardenDeps {
  api: GardenApi
  loadStatic: () => Promise<StaticData>
  now?: () => number
  setTimeout?: (fn: () => void, ms: number) => TimerId
  clearTimeout?: (id: TimerId) => void
}

interface Snapshot {
  plants: Plant[]
  planting: Planting | null
  seeds: Seed[]
  trays: Tray[]
}

const statusOf = (err: unknown): number => (err instanceof ApiError ? err.status : 0)

export function createGardenStore(deps: GardenDeps): GardenStore {
  const { api } = deps
  const setTimer = deps.setTimeout ?? ((fn, ms) => globalThis.setTimeout(fn, ms))
  const clearTimer = deps.clearTimeout ?? (id => globalThis.clearTimeout(id))

  let state: GardenState = {
    static: null,
    plants: [],
    planting: null,
    seeds: [],
    seedsOnServer: false,
    trays: [],
    traysOnServer: false,
    status: { kind: 'saved' },
    online: true,
    canUndo: false,
    canRedo: false,
  }
  const listeners = new Set<() => void>()
  let undoStack: Snapshot[] = []
  let redoStack: Snapshot[] = []

  // What still has to reach the server.
  let dirtyPlants = false
  let dirtyPlanting = false
  let dirtySeeds = false
  let dirtyTrays = false
  let saving = false
  let flushAgain = false
  let saveTimer: TimerId | null = null
  let retryTimer: TimerId | null = null
  let recheckTimer: TimerId | null = null

  const dirty = () => dirtyPlants || dirtyPlanting || dirtySeeds || dirtyTrays
  const pending = () => dirty() || saving
  const snapshot = (): Snapshot => ({ plants: state.plants, planting: state.planting, seeds: state.seeds, trays: state.trays })

  function set(patch: Partial<GardenState>) {
    state = { ...state, ...patch, canUndo: undoStack.length > 0, canRedo: redoStack.length > 0 }
    for (const cb of [...listeners]) cb()
  }

  function problemsFor(s: Snapshot): string[] {
    const bedIds = state.static?.beds.map(b => b.id) ?? []
    return [
      ...validatePlants(s.plants, bedIds),
      ...(s.planting ? validatePlanting(s.planting, bedIds) : []),
      ...validateSeeds(s.seeds),
      ...validateTrays(s.trays, s.seeds.map(seed => seed.id)),
    ]
  }

  function cancel(timer: TimerId | null): null {
    if (timer !== null) clearTimer(timer)
    return null
  }

  function schedule() {
    saveTimer = cancel(saveTimer)
    retryTimer = cancel(retryTimer)
    saveTimer = setTimer(() => {
      saveTimer = null
      void flush()
    }, AUTOSAVE_MS)
  }

  async function flush(): Promise<void> {
    saveTimer = cancel(saveTimer)
    retryTimer = cancel(retryTimer)
    if (saving) {
      flushAgain = true
      return
    }
    if (!dirty()) return
    const found = problemsFor(state)
    if (found.length > 0) {
      set({ status: { kind: 'invalid', message: found[0] } })
      return
    }
    saving = true
    set({ status: { kind: 'saving' } })
    const plants = state.plants
    const planting = state.planting
    const seeds = state.seeds
    const trays = state.trays
    let sendPlants = dirtyPlants
    let sendPlanting = dirtyPlanting && planting !== null
    let sendSeeds = dirtySeeds && state.seedsOnServer
    let sendTrays = dirtyTrays && state.traysOnServer
    dirtyPlants = false
    dirtyPlanting = false
    dirtySeeds = false
    dirtyTrays = false
    try {
      if (sendPlants) {
        await api.savePlants(plants)
        sendPlants = false
      }
      if (sendPlanting) {
        await api.savePlanting(planting!)
        sendPlanting = false
      }
      // Seeds before trays: a tray may name a seed that is new in this save.
      if (sendSeeds) {
        await api.saveSeeds(seeds)
        sendSeeds = false
      }
      if (sendTrays) {
        await api.saveTrays(trays)
        sendTrays = false
      }
    } catch (err) {
      // Keep the draft: whatever didn't reach the server is still to be saved.
      dirtyPlants ||= sendPlants
      dirtyPlanting ||= sendPlanting
      dirtySeeds ||= sendSeeds
      dirtyTrays ||= sendTrays
      saving = false
      flushAgain = false
      if (statusOf(err) === 401) {
        set({ status: { kind: 'signed-out' } })
      } else {
        set({ status: { kind: 'offline' } })
        retryTimer = setTimer(() => {
          retryTimer = null
          void flush()
        }, RETRY_MS)
      }
      return
    }
    saving = false
    if (flushAgain || (dirty() && saveTimer === null)) {
      flushAgain = false
      return flush()
    }
    if (!dirty()) set({ status: { kind: 'saved' } })
  }

  async function staticData(): Promise<StaticData> {
    if (state.static) return state.static
    const data = await deps.loadStatic()
    set({ static: data })
    return data
  }

  function startRecheck() {
    recheckTimer = cancel(recheckTimer)
    recheckTimer = setTimer(() => {
      recheckTimer = null
      void fromServer()
    }, RETRY_MS)
  }

  /** Reads plants and plan from the server. On success, keeps any pending draft and saves it. */
  async function fromServer(): Promise<void> {
    const data = await staticData()
    let plants: Plant[]
    let planting: Planting | null
    let seeds: Seed[] | null
    let trays: Tray[] | null
    try {
      ;[plants, planting, seeds, trays] = await Promise.all([
        api.getPlants(),
        api.getPlanting(PLAN_YEAR),
        api.getSeeds(),
        api.getTrays(),
      ])
    } catch (err) {
      if (statusOf(err) === 401) {
        set({ status: { kind: 'signed-out' } })
        return
      }
      if (state.online && state.planting !== null) {
        // We already have server data (and maybe a draft): keep it, show the server as
        // unreachable and try again in 30 s; a pending draft is saved once it answers.
        set({ status: { kind: 'offline' } })
        startRecheck()
        return
      }
      if (!pending()) {
        set({
          plants: data.plants,
          planting: data.planting,
          seeds: data.seeds,
          seedsOnServer: false,
          trays: data.trays,
          traysOnServer: false,
          online: false,
          status: { kind: 'offline' },
        })
      } else {
        set({ online: false, status: { kind: 'offline' } })
      }
      startRecheck()
      return
    }
    recheckTimer = cancel(recheckTimer)
    const traysOnServer = trays !== null
    const seedsOnServer = seeds !== null
    if (pending()) {
      set({ online: true, seedsOnServer, traysOnServer })
      await flush()
      return
    }
    // A fresh database has no plan yet: start from the file, and the first save stores it.
    const noPlan = planting === null
    undoStack = []
    redoStack = []
    dirtyPlanting = noPlan
    set({
      plants,
      planting: planting ?? data.planting,
      seeds: seeds ?? data.seeds,
      seedsOnServer,
      trays: trays ?? data.trays,
      traysOnServer,
      online: true,
      status: { kind: 'saved' },
    })
  }

  function edit(next: Snapshot) {
    if (!state.online || state.planting === null) return
    undoStack.push(snapshot())
    if (undoStack.length > UNDO_DEPTH) undoStack.shift()
    redoStack = []
    apply(next)
  }

  /** Puts a snapshot in place, marks what changed for saving and schedules the save. */
  function apply(next: Snapshot) {
    if (next.plants !== state.plants) dirtyPlants = true
    if (next.planting !== state.planting) dirtyPlanting = true
    if (next.seeds !== state.seeds) dirtySeeds = true
    if (next.trays !== state.trays) dirtyTrays = true
    const found = problemsFor(next)
    const status: SaveStatus =
      state.status.kind === 'signed-out'
        ? state.status
        : found.length > 0
          ? { kind: 'invalid', message: found[0] }
          : { kind: 'saving' }
    set({ plants: next.plants, planting: next.planting, seeds: next.seeds, trays: next.trays, status })
    schedule()
  }

  return {
    getState: () => state,

    load: fromServer,

    async refresh() {
      if (!state.online) {
        await fromServer()
        return
      }
      if (pending()) {
        await flush()
        return
      }
      await fromServer()
    },

    editPlants(fn) {
      edit({ ...snapshot(), plants: fn(state.plants) })
    },

    editPlanting(fn) {
      if (state.planting === null) return
      edit({ ...snapshot(), planting: fn(state.planting) })
    },

    editTrays(fn) {
      if (!state.traysOnServer) return
      edit({ ...snapshot(), trays: fn(state.trays) })
    },

    editSeeds(fn) {
      if (!state.seedsOnServer) return
      edit({ ...snapshot(), seeds: fn(state.seeds) })
    },

    undo() {
      if (!state.online) return
      const prev = undoStack.pop()
      if (!prev) return
      redoStack.push(snapshot())
      apply(prev)
    },

    redo() {
      if (!state.online) return
      const next = redoStack.pop()
      if (!next) return
      undoStack.push(snapshot())
      apply(next)
    },

    subscribe(cb) {
      listeners.add(cb)
      return () => {
        listeners.delete(cb)
      }
    },
  }
}
