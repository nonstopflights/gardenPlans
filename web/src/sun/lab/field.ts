// The obstacle field the GPU marches through: one RGBA float per DSM cell.
//   r = top of the obstacle above ground (m), 0 where nothing blocks the sun
//   g = base of the obstacle (m), so a crown can float over a trunk
//   b = transmittance: 0 opaque, 0.6 glass, -1 deciduous (the season's leafT is used)
// It mirrors sunlit() in ../shadow.ts exactly, plus obstacles the user adds.
import type { ObstacleKind, ShadowModel } from '../shadow'

export interface AddedObstacle {
  id: number
  kind: ObstacleKind
  /** Centre, east/north metres. */
  E: number
  N: number
  /** Radius for a tree, half-length for a wall. */
  r: number
  top: number
  base: number
  /** 'round' paints a disc (tree, shrub); 'wall' paints a line r long each side along bearing. */
  shape: 'round' | 'wall'
  /** Wall bearing in degrees clockwise from north. */
  bearing?: number
}

export interface Field {
  W: number
  H: number
  res: number
  E0: number
  N1: number
  data: Float32Array
  maxTop: number
}

const KIND_B: Record<ObstacleKind, number> = { solid: 0, evergreen: 0, glass: 0.6, deciduous: -1 }

/** Builds the field from the DSM groups that are switched on, then paints the added obstacles over it. */
export function buildField(model: ShadowModel, added: AddedObstacle[] = []): Field {
  const { W, H, res, E0, N1, norm, grp, groups } = model
  const data = new Float32Array(W * H * 4)
  let maxTop = 0
  for (const k in groups) if (groups[k].on) maxTop = Math.max(maxTop, groups[k].top)
  for (let c = 0; c < W * H; c++) {
    const g = grp[c]
    if (!g) continue
    const G = groups[g]
    if (!G || !G.on) continue
    const top = (norm[c] / 255) * G.top
    if (top <= 0) continue
    data[c * 4] = top
    data[c * 4 + 1] = G.base
    data[c * 4 + 2] = KIND_B[G.kind]
  }
  for (const o of added) {
    maxTop = Math.max(maxTop, o.top)
    paint(o, (c, falloff) => {
      // A tree's crown is domed: full height in the middle, 70% at the rim.
      const top = o.shape === 'round' ? o.top * (0.7 + 0.3 * falloff) : o.top
      if (top <= data[c * 4]) return
      data[c * 4] = top
      data[c * 4 + 1] = o.base
      data[c * 4 + 2] = KIND_B[o.kind]
    })
  }
  return { W, H, res, E0, N1, data, maxTop }

  function paint(o: AddedObstacle, set: (cell: number, falloff: number) => void) {
    const reach = o.r + res
    const i0 = Math.max(0, Math.floor((N1 - (o.N + reach)) / res))
    const i1 = Math.min(H - 1, Math.floor((N1 - (o.N - reach)) / res))
    const j0 = Math.max(0, Math.floor((o.E - reach - E0) / res))
    const j1 = Math.min(W - 1, Math.floor((o.E + reach - E0) / res))
    const b = ((o.bearing ?? 0) * Math.PI) / 180
    const ax = Math.sin(b)
    const ay = Math.cos(b)
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const x = E0 + (j + 0.5) * res - o.E
        const y = N1 - (i + 0.5) * res - o.N
        if (o.shape === 'round') {
          const d = Math.hypot(x, y)
          if (d <= o.r) set(i * W + j, 1 - d / o.r)
        } else {
          const along = x * ax + y * ay
          const across = Math.abs(x * ay - y * ax)
          if (Math.abs(along) <= o.r && across <= res * 0.5) set(i * W + j, 1)
        }
      }
    }
  }
}

/** The CPU twin of the shader's march, used to check the field encodes the DSM the way sunlit() reads it. */
export function sunlitField(
  f: Field,
  E: number,
  N: number,
  z: number,
  sun: { sx: number; sy: number; ta: number },
  leaf: number,
): number {
  const step = 0.35
  let T = 1
  const dmax = Math.min(160, (f.maxTop - z) / sun.ta)
  for (let d = step; d <= dmax; d += step) {
    const x = E + sun.sx * d
    const y = N + sun.sy * d
    const i = Math.floor((f.N1 - y) / f.res)
    const j = Math.floor((x - f.E0) / f.res)
    if (i < 0 || j < 0 || i >= f.H || j >= f.W) break
    const c = (i * f.W + j) * 4
    const top = f.data[c]
    if (top <= 0) continue
    const rz = z + d * sun.ta
    if (rz < top && rz >= f.data[c + 1]) {
      const t = f.data[c + 2] < 0 ? leaf : f.data[c + 2]
      if (t === 0) return 0
      if (t < T) T = t
    }
  }
  return T
}
