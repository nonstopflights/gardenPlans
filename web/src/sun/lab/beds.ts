// Beds in east/north metres, and per-bed figures read off a GPU result grid.
import type { Bed } from '../../data/types'
import type { Field } from './field'

const TH = (133 * Math.PI) / 180
const UE: [number, number] = [Math.sin(TH), Math.cos(TH)]
const VE: [number, number] = [Math.sin(TH - Math.PI / 2), Math.cos(TH - Math.PI / 2)]

/** Bed frame (u along the rows, v across) to east/north. */
export const uvToEN = (u: number, v: number): [number, number] => [u * UE[0] + v * VE[0], u * UE[1] + v * VE[1]]
/** East/north to the bed frame; the frame is orthonormal, so this is the transpose. */
export const enToUV = (E: number, N: number): [number, number] => [E * UE[0] + N * UE[1], E * VE[0] + N * VE[1]]

/** True when (E, N) lies on the bed. L runs along u, W along v, as BedMap draws them. */
export function onBed(bed: Bed, E: number, N: number): boolean {
  const [u, v] = enToUV(E, N)
  const du = u - bed.u
  const dv = v - bed.v
  if (bed.d !== undefined) return Math.hypot(du, dv) <= bed.d / 2
  return Math.abs(du) <= (bed.L ?? 0) / 2 && Math.abs(dv) <= (bed.W ?? 0) / 2
}

/** Mean, min and max of a per-cell grid over each bed's cells. */
export function bedStats(beds: Bed[], f: Pick<Field, 'W' | 'H' | 'res' | 'E0' | 'N1'>, grid: Float32Array) {
  const out: Record<string, { mean: number; min: number; max: number; cells: number }> = {}
  for (const bed of beds) {
    const [E, N] = uvToEN(bed.u, bed.v)
    const reach = Math.max(bed.L ?? 0, bed.W ?? 0, bed.d ?? 0)
    let sum = 0
    let n = 0
    let lo = Infinity
    let hi = -Infinity
    const i0 = Math.max(0, Math.floor((f.N1 - (N + reach)) / f.res))
    const i1 = Math.min(f.H - 1, Math.floor((f.N1 - (N - reach)) / f.res))
    const j0 = Math.max(0, Math.floor((E - reach - f.E0) / f.res))
    const j1 = Math.min(f.W - 1, Math.floor((E + reach - f.E0) / f.res))
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        if (!onBed(bed, f.E0 + (j + 0.5) * f.res, f.N1 - (i + 0.5) * f.res)) continue
        const x = grid[i * f.W + j]
        sum += x
        n++
        lo = Math.min(lo, x)
        hi = Math.max(hi, x)
      }
    }
    out[bed.id] = { mean: n ? sum / n : NaN, min: lo, max: hi, cells: n }
  }
  return out
}
