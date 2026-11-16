import type { Plant, Planting, StaticData } from '../data/types'
import { validatePlanting, validatePlants } from '../data/validate'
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
  let saving = false
  let flushAgain = false
  let saveTimer: TimerId | null = null
  let retryTimer: TimerId | null = null
  let recheckTimer: TimerId | null = null

  const pending = () => dirtyPlants || dirtyPlanting || saving

  function set(patch: Partial<GardenState>) {
    state = { ...state, ...patch, canUndo: undoStack.length > 0, canRedo: redoStack.length > 0 }
    for (const cb of [...listeners]) cb()
  }

  function problemsFor(s: Snapshot): string[] {
    const bedIds = state.static?.beds.map(b => b.id) ?? []
    return [...validatePlants(s.plants, bedIds), ...(s.planting ? validatePlanting(s.planting, bedIds) : [])]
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
    if (!dirtyPlants && !dirtyPlanting) return
    const found = problemsFor(state)
    if (found.length > 0) {
      set({ status: { kind: 'invalid', message: found[0] } })
      return
    }
    saving = true
    set({ status: { kind: 'saving' } })
    const plants = state.plants
    const planting = state.planting
    let sendPlants = dirtyPlants
    let sendPlanting = dirtyPlanting && planting !== null
    dirtyPlants = false
    dirtyPlanting = false
    try {
      if (sendPlants) {
        await api.savePlants(plants)
        sendPlants = false
      }
      if (sendPlanting) {
        await api.savePlanting(planting!)
        sendPlanting = false
      }
    } catch (err) {
      // Keep the draft: whatever didn't reach the server is still to be saved.
      dirtyPlants ||= sendPlants
      dirtyPlanting ||= sendPlanting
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
    if (flushAgain || ((dirtyPlants || dirtyPlanting) && saveTimer === null)) {
      flushAgain = false
      return flush()
    }
    if (!dirtyPlants && !dirtyPlanting) set({ status: { kind: 'saved' } })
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
    try {
      ;[plants, planting] = await Promise.all([api.getPlants(), api.getPlanting(PLAN_YEAR)])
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
        set({ plants: data.plants, planting: data.planting, online: false, status: { kind: 'offline' } })
      } else {
        set({ online: false, status: { kind: 'offline' } })
      }
      startRecheck()
      return
    }
    recheckTimer = cancel(recheckTimer)
    if (pending()) {
      set({ online: true })
      await flush()
      return
    }
    // A fresh database has no plan yet: start from the file, and the first save stores it.
    const noPlan = planting === null
    undoStack = []
    redoStack = []
    dirtyPlanting = noPlan
    set({ plants, planting: planting ?? data.planting, online: true, status: { kind: 'saved' } })
  }

  function edit(next: Snapshot) {
    if (!state.online || state.planting === null) return
    undoStack.push({ plants: state.plants, planting: state.planting })
    if (undoStack.length > UNDO_DEPTH) undoStack.shift()
    redoStack = []
    apply(next)
  }

  /** Puts a snapshot in place, marks what changed for saving and schedules the save. */
  function apply(next: Snapshot) {
    if (next.plants !== state.plants) dirtyPlants = true
    if (next.planting !== state.planting) dirtyPlanting = true
    const found = problemsFor(next)
    const status: SaveStatus =
      state.status.kind === 'signed-out'
        ? state.status
        : found.length > 0
          ? { kind: 'invalid', message: found[0] }
          : { kind: 'saving' }
    set({ plants: next.plants, planting: next.planting, status })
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
      edit({ plants: fn(state.plants), planting: state.planting })
    },

    editPlanting(fn) {
      if (state.planting === null) return
      edit({ plants: state.plants, planting: fn(state.planting) })
    },

    undo() {
      if (!state.online) return
      const prev = undoStack.pop()
      if (!prev) return
      redoStack.push({ plants: state.plants, planting: state.planting })
      apply(prev)
    },

    redo() {
      if (!state.online) return
      const next = redoStack.pop()
      if (!next) return
      undoStack.push({ plants: state.plants, planting: state.planting })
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
