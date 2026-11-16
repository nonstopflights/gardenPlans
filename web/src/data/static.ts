import type { Bed, MonthSun, Plant, Planting, Site, StaticData } from './types'

export const SUPPORTED_CONTRACT_MAJOR = 1

interface ManifestFile {
  id: string
  path: string
}

interface Manifest {
  contractVersion: string
  files: ManifestFile[]
}

interface BedResult {
  monthly: number[]
}

async function getJSON<T>(fetchFn: typeof fetch, path: string): Promise<T> {
  const res = await fetchFn(`/data/${path}`)
  if (!res.ok) throw new Error(`Could not load /data/${path} (${res.status})`)
  return (await res.json()) as T
}

/** Loads the static contract files the web app needs, via /data/manifest.json. */
export async function loadStatic(fetchFn: typeof fetch = fetch): Promise<StaticData> {
  const manifest = await getJSON<Manifest>(fetchFn, 'manifest.json')
  const major = Number(String(manifest.contractVersion ?? '').split('.')[0])
  if (major !== SUPPORTED_CONTRACT_MAJOR) {
    throw new Error(
      `The data manifest is contract ${manifest.contractVersion}; this app reads ${SUPPORTED_CONTRACT_MAJOR}.x`,
    )
  }
  const pathOf = (id: string): string => {
    const entry = manifest.files.find(f => f.id === id)
    if (!entry) throw new Error(`The data manifest has no "${id}" file`)
    return entry.path
  }
  const [site, beds, sunHours, direction, plants, planting] = await Promise.all([
    getJSON<Site>(fetchFn, pathOf('site')),
    getJSON<Bed[]>(fetchFn, pathOf('beds')),
    getJSON<Record<string, BedResult>>(fetchFn, pathOf('sunHours')),
    getJSON<Record<string, Record<string, MonthSun>>>(fetchFn, pathOf('sunByTimeOfDay')),
    getJSON<Plant[]>(fetchFn, pathOf('plants')),
    getJSON<Planting>(fetchFn, pathOf('planting')),
  ])
  const monthly: Record<string, Record<string, number>> = {}
  for (const [bed, result] of Object.entries(sunHours)) {
    const byMonth: Record<string, number> = {}
    site.months.forEach((m, i) => {
      byMonth[String(m)] = result.monthly[i]
    })
    monthly[bed] = byMonth
  }
  return { site, beds, monthly, direction, plants, planting }
}
