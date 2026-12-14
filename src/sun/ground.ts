// Direct-sun hours, or daily light, for every half metre of ground, computed on the GPU and
// drawn smoothly under the bed map. Same model and clock as dailyHours() in ./shadow.ts.
import { RAMP_STEPS, ramp } from './ramp'
import { leafT, makeModel, type ShadowModel } from './shadow'
import { DLI_STEPS } from './lab/clearsky'
import { uvToEN } from './lab/beds'
import { buildField } from './lab/field'
import { createSunGpu, type SunGpu } from './lab/gpu'
import { fetchMonth } from './lab/openmeteo'
import { clearSkySamples, dayOfYear, hoursSamples, monthDays, weatherSamples, type SampleSet } from './lab/samples'

/**
 * What the ground shows:
 *   hours    direct-sun hours a day
 *   clear    daily light integral (mol/m²/day of PAR) under clear skies
 *   weather  daily light integral from that month's recorded sunshine and cloud
 */
export type Light = 'hours' | 'clear' | 'weather'

export interface Ground {
  light: Light
  model: ShadowModel
  /** Average per day for each DSM cell, row 0 = northern edge: hours, or mol/m². */
  values: Float32Array
  /** The year whose weather was used, for 'weather'. */
  weatherYear?: number
}

/** True where WebGL2 exists; false in tests and very old browsers. */
export const canComputeGround = () => typeof WebGL2RenderingContext !== 'undefined'

/** Legend steps for a light mode, darkest first. Index i is drawn in the sun ramp's i-th colour. */
export const groundSteps = (light: Light) => (light === 'hours' ? RAMP_STEPS : DLI_STEPS)

/** Fill and text colour for a value, on the same five colours as the sun ramp. */
export function groundRamp(light: Light, x: number) {
  const steps = groundSteps(light)
  let i = 0
  for (let k = 0; k < steps.length; k++) if (x >= steps[k].min) i = k
  return ramp(RAMP_STEPS[i].min)
}

/**
 * The most recent year in which `month` is over, with a week's margin for the weather
 * archive to catch up. In late November 2026, June is 2026 and November is 2025.
 */
export function weatherYearFor(month: number, now = new Date()): number {
  const y = now.getFullYear()
  return Date.UTC(y, month, 1) + 7 * 86400000 <= now.getTime() ? y : y - 1
}

let modelPromise: Promise<ShadowModel> | null = null
let gpu: SunGpu | null = null
const cache = new Map<string, Ground>()
let current = 0

function loadModel(): Promise<ShadowModel> {
  modelPromise ??= fetch('/data/dsm.json')
    .then(r => {
      if (!r.ok) throw new Error(`Could not load /data/dsm.json (${r.status})`)
      return r.json()
    })
    .then(makeModel)
    .catch(e => {
      modelPromise = null
      throw e
    })
  return modelPromise
}

const nextFrame = () => new Promise<void>(r => requestAnimationFrame(() => r()))
const superseded = () => new DOMException('Superseded', 'AbortError')

/**
 * Month-average values on the ground. Hours and clear-sky light use every third day of
 * `year`'s month; weather uses every hour of the month in weatherYearFor(month), fetched
 * from Open-Meteo with the location rounded to 0.1°. Results are cached; starting another
 * run cancels one in progress, which then rejects with an AbortError.
 */
export async function monthGround(year: number, month: number, light: Light = 'hours'): Promise<Ground> {
  const run = ++current
  const model = await loadModel()
  const weatherYear = light === 'weather' ? weatherYearFor(month) : undefined
  const key = `${light}-${weatherYear ?? year}-${month}`
  const hit = cache.get(key)
  if (hit) return hit
  const site = { lat: model.lat, lon: model.lon }
  let set: SampleSet
  if (light === 'hours') set = hoursSamples(site, monthDays(year, month, 3), 15)
  else if (light === 'clear') set = clearSkySamples(site, monthDays(year, month, 3), 15)
  else set = weatherSamples(site, await fetchMonth(site.lat, site.lon, weatherYear!, month), 10)
  if (run !== current) throw superseded()
  if (!set.days) throw new Error('No weather recorded for that month yet')

  if (!gpu) {
    gpu = createSunGpu(0.5)
    gpu.setField(buildField(model))
  }
  // Diffuse light reaches a spot in proportion to how much open sky it sees.
  const sky = light === 'hours' ? null : gpu.skyView(leafT(dayOfYear(year, month, 15)))
  gpu.start(set.samples)
  while (!gpu.step(3)) {
    await nextFrame()
    if (run !== current) throw superseded()
  }
  const values = gpu.read()
  const diffuse = set.diffuse / set.days
  for (let c = 0; c < values.length; c++) values[c] = values[c] / set.days + (sky ? diffuse * sky[c] : 0)
  const g: Ground = { light, model, values, weatherYear }
  cache.set(key, g)
  return g
}

const hex = (h: string): [number, number, number] => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) as [number, number, number]
const FILLS = RAMP_STEPS.map(s => hex(ramp(s.min).fill))

/** Bilinear sample of the per-cell grid at (E, N), using cell centres. */
export function sampleGround(g: Pick<Ground, 'model' | 'values'>, E: number, N: number): number {
  const { E0, N1, res, W, H } = g.model
  const x = Math.min(W - 1, Math.max(0, (E - E0) / res - 0.5))
  const y = Math.min(H - 1, Math.max(0, (N1 - N) / res - 0.5))
  const j = Math.min(W - 2, Math.floor(x))
  const i = Math.min(H - 2, Math.floor(y))
  const fx = x - j
  const fy = y - i
  const h = g.values
  const a = h[i * W + j] * (1 - fx) + h[i * W + j + 1] * fx
  const b = h[(i + 1) * W + j] * (1 - fx) + h[(i + 1) * W + j + 1] * fx
  return a * (1 - fy) + b * fy
}

/**
 * Paints the ground into an RGBA buffer `w`×`h` pixels covering the bed map's
 * extent: u from u0 across `uSpan` metres, v from v0 down `vSpan` metres (page-up is +v).
 * Colours are the app's stepped sun ramp, so contours stay crisp.
 */
export function paintGround(
  g: Pick<Ground, 'model' | 'values' | 'light'>,
  w: number,
  h: number,
  frame: { u0: number; v0: number; uSpan: number; vSpan: number },
): Uint8ClampedArray {
  const steps = groundSteps(g.light)
  const out = new Uint8ClampedArray(w * h * 4)
  for (let py = 0; py < h; py++) {
    const v = frame.v0 - ((py + 0.5) / h) * frame.vSpan
    for (let px = 0; px < w; px++) {
      const u = frame.u0 + ((px + 0.5) / w) * frame.uSpan
      const [E, N] = uvToEN(u, v)
      const x = sampleGround(g, E, N)
      let k = 0
      for (let s = 0; s < steps.length; s++) if (x >= steps[s].min) k = s
      const rgb = FILLS[k]
      const o = (py * w + px) * 4
      out[o] = rgb[0]
      out[o + 1] = rgb[1]
      out[o + 2] = rgb[2]
      out[o + 3] = 255
    }
  }
  return out
}
