// Obstacle (shadow) model over the DSM grid. Ported from projects/site/sun.js.
import { RAD, localToUtcMs, solarPosition } from './solar'

export type ObstacleKind = 'deciduous' | 'evergreen' | 'solid' | 'glass'

export interface ObstacleGroup {
  name: string
  kind: ObstacleKind
  top: number
  base: number
  on: boolean
}

export interface ShadowModel {
  E0: number
  N1: number
  res: number
  W: number
  H: number
  norm: Uint8Array
  grp: Uint8Array
  groups: Record<string, ObstacleGroup>
  lat: number
  lon: number
}

interface DsmFile {
  E0: number
  N1: number
  res: number
  W: number
  H: number
  norm: string
  grp: string
  groups: Record<string, Omit<ObstacleGroup, 'on'>>
  lat: number
  lon: number
}

function decodeB64(b64: string): Uint8Array {
  const s = atob(b64)
  const a = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i)
  return a
}

export function makeModel(dsm: unknown): ShadowModel {
  const f = dsm as DsmFile
  const groups: Record<string, ObstacleGroup> = {}
  for (const k in f.groups) groups[k] = { ...f.groups[k], on: true }
  return {
    E0: f.E0, N1: f.N1, res: f.res, W: f.W, H: f.H,
    norm: decodeB64(f.norm), grp: decodeB64(f.grp), groups, lat: f.lat, lon: f.lon,
  }
}

/** Deciduous transmittance through the season (oaks leaf out ~early May, drop by late Nov in Lancaster Co.). */
export function leafT(doy: number): number {
  const off = 0.55
  const on = 0.08
  if (doy < 105 || doy >= 335) return off
  if (doy < 135) return off + ((on - off) * (doy - 105)) / 30
  if (doy < 288) return on
  return on + ((off - on) * (doy - 288)) / 47
}

const KIND_T: Record<string, number> = { solid: 0, evergreen: 0, glass: 0.6 }

/** Fraction of direct sun reaching point (E, N, z). sun alt/az in degrees. */
export function sunlit(
  model: ShadowModel,
  E: number,
  N: number,
  z: number,
  sun: { alt: number; az: number },
  doy: number,
): number {
  if (sun.alt <= 1) return 0
  const ta = Math.tan(sun.alt * RAD)
  const sx = Math.sin(sun.az * RAD)
  const sy = Math.cos(sun.az * RAD)
  const { E0, N1, res, W, H, norm, grp, groups } = model
  const step = 0.35
  let T = 1
  const lt = leafT(doy)
  let maxTop = 0
  for (const k in groups) if (groups[k].on) maxTop = Math.max(maxTop, groups[k].top)
  const dmax = Math.min(160, (maxTop - z) / ta)
  for (let d = step; d <= dmax; d += step) {
    const x = E + sx * d
    const y = N + sy * d
    const i = Math.floor((N1 - y) / res)
    const j = Math.floor((x - E0) / res)
    if (i < 0 || j < 0 || i >= H || j >= W) break
    const c = i * W + j
    const g = grp[c]
    if (!g) continue
    const G = groups[g]
    if (!G || !G.on) continue
    const rz = z + d * ta
    const top = (norm[c] / 255) * G.top
    if (rz < top && rz >= G.base) {
      const t = G.kind === 'deciduous' ? lt : KIND_T[G.kind]
      if (t === 0) return 0
      if (t < T) T = t
    }
  }
  return T
}

/** Direct-sun hours for a list of [E, N, z] points on a local date; step in minutes. */
export function dailyHours(
  model: ShadowModel,
  points: [number, number, number][],
  y: number,
  m: number,
  d: number,
  stepMin = 10,
): { hours: number[]; daylight: number } {
  const doy = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 86400000)
  const acc = new Float32Array(points.length)
  let daylight = 0
  for (let t = 4; t < 21; t += stepMin / 60) {
    const sun = solarPosition(localToUtcMs(y, m, d, t + stepMin / 120), model.lat, model.lon)
    if (sun.alt <= 1) continue
    daylight += stepMin / 60
    for (let p = 0; p < points.length; p++) {
      const P = points[p]
      acc[p] += (sunlit(model, P[0], P[1], P[2], sun, doy) * stepMin) / 60
    }
  }
  return { hours: Array.from(acc), daylight }
}
