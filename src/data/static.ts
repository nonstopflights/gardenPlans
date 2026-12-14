import type { Bed, JournalEntry, MonthSun, Photo, Plant, Planting, Seed, Site, StaticData, Tray } from './types'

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
  const optional = async <T>(id: string): Promise<T[]> => {
    const entry = manifest.files.find(f => f.id === id)
    return entry ? getJSON<T[]>(fetchFn, entry.path) : []
  }
  const optionalObject = async <T>(id: string): Promise<T | Record<string, never>> => {
    const entry = manifest.files.find(f => f.id === id)
    return entry ? getJSON<T>(fetchFn, entry.path) : {}
  }
  const [site, beds, sunHours, direction, plants, planting, seeds, trays, sunNeeds, cropShade, photos, journal] = await Promise.all([
    getJSON<Site>(fetchFn, pathOf('site')),
    getJSON<Bed[]>(fetchFn, pathOf('beds')),
    getJSON<Record<string, BedResult>>(fetchFn, pathOf('sunHours')),
    getJSON<Record<string, Record<string, MonthSun>>>(fetchFn, pathOf('sunByTimeOfDay')),
    getJSON<Plant[]>(fetchFn, pathOf('plants')),
    getJSON<Planting>(fetchFn, pathOf('planting')),
    optional<Seed>('seeds'),
    optional<Tray>('trays'),
    optionalObject<StaticData['sunNeeds']>('sunNeeds'),
    optionalObject<StaticData['cropShade']>('cropShade'),
    optional<Photo>('photos'),
    optional<JournalEntry>('journal'),
  ])
  const monthly: Record<string, Record<string, number>> = {}
  for (const [bed, result] of Object.entries(sunHours)) {
    const byMonth: Record<string, number> = {}
    site.months.forEach((m, i) => {
      byMonth[String(m)] = result.monthly[i]
    })
    monthly[bed] = byMonth
  }
  return { site, beds, monthly, direction, plants, planting, seeds, trays, sunNeeds, cropShade, photos, journal }
}
