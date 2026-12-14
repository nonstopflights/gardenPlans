import { createContext, createElement, useContext, useSyncExternalStore, type ReactNode } from 'react'
import type { GardenState, GardenStore } from './garden'

const GardenContext = createContext<GardenStore | null>(null)

export function GardenProvider({ store, children }: { store: GardenStore; children?: ReactNode }) {
  return createElement(GardenContext.Provider, { value: store }, children)
}

/** The store itself, for its actions (edit, undo, load...). */
export function useGardenStore(): GardenStore {
  const store = useContext(GardenContext)
  if (!store) throw new Error('useGarden needs a GardenProvider')
  return store
}

/**
 * A slice of garden state. `select` must return a value that is stable while the state is
 * unchanged (a field, a primitive), not a new object on every call.
 */
export function useGarden<T>(select: (s: GardenState) => T): T {
  const store = useGardenStore()
  return useSyncExternalStore(store.subscribe, () => select(store.getState()))
}
