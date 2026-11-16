import type { Plant, Planting } from '../data/types'

/** A failed call to the garden server. status 0 means the network failed or the answer was not JSON. */
export class ApiError extends Error {
  readonly status: number
  constructor(status: number, message = `The garden server answered ${status}`) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export interface Api {
  getPlants(): Promise<Plant[]>
  getPlanting(year: number): Promise<Planting | null>
  savePlants(items: Plant[]): Promise<void>
  savePlanting(plan: Planting): Promise<void>
}

async function call(fetchFn: typeof fetch, path: string, init?: RequestInit): Promise<unknown> {
  let res: Response
  try {
    res = await fetchFn(`/api/rpc/${path}`, { credentials: 'same-origin', ...init })
  } catch {
    throw new ApiError(0, "Can't reach the garden server")
  }
  if (!res.ok) throw new ApiError(res.status)
  const text = await res.text()
  if (text.trim() === '') return null
  try {
    return JSON.parse(text)
  } catch {
    // A proxy error page or similar: the server is not really answering.
    throw new ApiError(0, 'The garden server sent something that is not JSON')
  }
}

function post(fetchFn: typeof fetch, path: string, body: unknown): Promise<unknown> {
  return call(fetchFn, path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export function createApi(fetchFn: typeof fetch = (...a) => fetch(...a)): Api {
  return {
    async getPlants() {
      const plants = await call(fetchFn, 'garden_plants')
      return (plants ?? []) as Plant[]
    },
    async getPlanting(year) {
      return (await call(fetchFn, `garden_planting?year=${encodeURIComponent(year)}`)) as Planting | null
    },
    async savePlants(items) {
      await post(fetchFn, 'save_plants', { items })
    },
    async savePlanting(plan) {
      await post(fetchFn, 'save_planting', { plan })
    },
  }
}

const defaultApi = createApi()
export const getPlants = defaultApi.getPlants
export const getPlanting = defaultApi.getPlanting
export const savePlants = defaultApi.savePlants
export const savePlanting = defaultApi.savePlanting
