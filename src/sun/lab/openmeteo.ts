// Open-Meteo historical weather (https://open-meteo.com, data CC BY 4.0; free for
// non-commercial use, commercial use needs their API plan).
// The garden's coordinates are rounded to 0.1° (about 10 km) before they leave the
// browser: the reanalysis grid is that coarse anyway, so nothing is lost.
import { localToUtcMs } from '../solar'
import type { WeatherHour } from './samples'

export const roundCoord = (x: number) => Math.round(x * 10) / 10

export function archiveUrl(lat: number, lon: number, start: string, end: string): string {
  const q = new URLSearchParams({
    latitude: roundCoord(lat).toFixed(1),
    longitude: roundCoord(lon).toFixed(1),
    start_date: start,
    end_date: end,
    hourly: 'direct_normal_irradiance,diffuse_radiation',
    timezone: 'GMT',
  })
  return `https://archive-api.open-meteo.com/v1/archive?${q}`
}

interface ArchiveResponse {
  hourly?: {
    time?: string[]
    direct_normal_irradiance?: (number | null)[]
    diffuse_radiation?: (number | null)[]
  }
}

/**
 * Open-Meteo labels each hour by its end ("backwards averaged"), so 13:00 is the mean
 * over 12:00–13:00. Hours with missing values are dropped.
 */
export function parseArchive(json: unknown): WeatherHour[] {
  const h = (json as ArchiveResponse).hourly
  if (!h?.time || !h.direct_normal_irradiance || !h.diffuse_radiation) throw new Error('No hourly radiation in the response')
  const out: WeatherHour[] = []
  for (let i = 0; i < h.time.length; i++) {
    const dni = h.direct_normal_irradiance[i]
    const dhi = h.diffuse_radiation[i]
    if (dni == null || dhi == null) continue
    const endMs = Date.parse(`${h.time[i]}:00Z`)
    out.push({ startMs: endMs - 3600000, dni, dhi })
  }
  return out
}

export async function fetchMonth(lat: number, lon: number, y: number, m: number): Promise<WeatherHour[]> {
  const pad = (n: number) => String(n).padStart(2, '0')
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  // A day either side so local days at the month's edges are whole.
  const start = new Date(Date.UTC(y, m - 1, 1) - 86400000)
  const end = new Date(Date.UTC(y, m - 1, last) + 86400000)
  const iso = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
  const res = await fetch(archiveUrl(lat, lon, iso(start), iso(end)))
  if (!res.ok) throw new Error(`Open-Meteo ${res.status}`)
  const hours = parseArchive(await res.json())
  // Keep the hours whose local (Eastern) date falls inside the month.
  const lo = localToUtcMs(y, m, 1, 0)
  const hi = m === 12 ? localToUtcMs(y + 1, 1, 1, 0) : localToUtcMs(y, m + 1, 1, 0)
  return hours.filter(h => h.startMs >= lo && h.startMs < hi)
}
