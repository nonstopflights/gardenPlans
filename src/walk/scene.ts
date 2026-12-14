// The 3D walkthrough: terrain, beds, trees, the LiDAR scan, and the sun with shadows.
// Ported from site/walk.template.html; the inlined sun.js, dsm and terrain are now fetched data.
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { Sky } from 'three/addons/objects/Sky.js'
import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  SMAAEffect,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing'
import { N8AOPostPass } from 'n8ao'
import { makeModel } from '../sun/shadow'
import { localToUtcMs, solarPosition } from '../sun/solar'
import { createPathTrace, type PathTrace } from './pathtrace'
import { ghostScanMesh, loadSplat, type SplatLayer } from './splat'

const RAD = Math.PI / 180
/** The bed frame's u axis bearing is 133°; the scan is turned 43° to match. */
const PHI = 43
const TH = 133 * RAD
const UE: [number, number] = [Math.sin(TH), Math.cos(TH)]
const VE: [number, number] = [Math.sin(TH - Math.PI / 2), Math.cos(TH - Math.PI / 2)]

/** The still stops refining here; past this the noise is gone and the GPU can rest. */
export const STILL_SAMPLES = 200

/** Play day runs from 05:00 to 21:00. */
export const DAY_START = 5 * 60
export const DAY_END = 21 * 60

export interface TerrainBed {
  id: string
  u: number
  v: number
  L?: number
  W?: number
  d?: number
  /** Ground height under the bed, metres. */
  g: number
}

/** data/terrain.json */
export interface TerrainFile {
  W: number
  H: number
  res: number
  E0: number
  N1: number
  /** Base64 Int16 heights in centimetres, row-major from the north edge. */
  y: string
  /** Base64 Uint8 ground classes. */
  c: string
  /** Invisible shadow casters: [E, N, ground, height]. */
  casters: [number, number, number, number][]
  beds: TerrainBed[]
  /** Ground height at the tree beside the shed. */
  t11g: number
}

export interface WalkData {
  /** data/dsm.json, the same height model the sun map uses (gives lat/lon). */
  dsm: unknown
  terrain: TerrainFile
  /** URL of the scan (glTF JSON); its textures are fetched relative to it. */
  sceneUrl: string
  /** A Gaussian splat of the garden in scan coordinates (.splat/.ksplat/.ply); shown in place of the scan mesh. */
  splatUrl?: string
}

export type ViewName = 'overview' | 'house' | 'shed' | 'walk'

export const VIEW_NAMES: Record<ViewName, string> = {
  overview: 'Overview',
  house: 'From the house',
  shed: 'Shed corner',
  walk: 'Walk',
}

export interface WalkOptions {
  onBedClick(id: string): void
  /** Bed name tags are placed in this element (absolutely positioned over the canvas). */
  labels?: HTMLElement
  /** The compass needle; it is rotated so it points north on screen. */
  needle?: SVGElement
  /** 0..1 while the scan downloads. */
  onProgress?(fraction: number): void
  onLoaded?(): void
  onError?(): void
  /** The clock moved while playing (minutes after local midnight). */
  onTime?(minutes: number): void
  onPlayingChange?(playing: boolean): void
  /** The path-traced still: sample count while it refines, null when back to the live view. */
  onStill?(samples: number | null): void
  /** Jump instead of animating, and step the clock in half hours when playing. */
  reducedMotion?: boolean
  sky?: string
  outline?: string
}

export interface Walk {
  setTime(y: number, m: number, d: number, minutes: number): void
  play(): void
  stop(): void
  /** Fly to a viewpoint; `durationMs` stretches the flight (900 ms by default, instant with reduced motion). */
  setView(view: ViewName, durationMs?: number): void
  /** Slowly circle the orbit target (degrees a second); 0 stops. Ignored with reduced motion and in walk mode. */
  setAutoRotate(degreesPerSecond: number): void
  /** Walk mode: move by whole steps (forward, right), for the on-screen pad. */
  step(forward: number, right: number): void
  /** Path-trace the current view in place; any movement or change returns to the live view. */
  renderStill(): void
  stopStill(): void
  dispose(): void
}

/**
 * Unit vector toward the sun in scene axes (x = east, y = up, z = south) for a local
 * (US Eastern) date and time. Below the horizon y is negative.
 */
export function sunDirection(y: number, m: number, d: number, minutes: number, lat: number, lon: number): [number, number, number] {
  const s = solarPosition(localToUtcMs(y, m, d, minutes / 60), lat, lon)
  const alt = s.alt * RAD
  const az = s.az * RAD
  return [Math.sin(az) * Math.cos(alt), Math.sin(alt), -Math.cos(az) * Math.cos(alt)]
}

const DAY_HAZE = new THREE.Color('#c4d3de')
const DUSK_HAZE = new THREE.Color('#d9b394')
const NIGHT_HAZE = new THREE.Color('#2b3442')
const DAY_FILL = new THREE.Color('#eef4ff')
const DUSK_FILL = new THREE.Color('#ffd9b8')
// The splat's baked daylight, scaled to the hour: full at noon, warm and dim low, blue at night.
const SPLAT_DAY = new THREE.Color(1.25, 1.25, 1.25)
const SPLAT_DUSK = new THREE.Color(0.85, 0.62, 0.45)
const SPLAT_NIGHT = new THREE.Color(0.12, 0.15, 0.24)
/** How dark the live sun's shadows lie over the splat (which already has the day's soft shade baked in). */
const SPLAT_SHADOW = 0.45

const uv2en =(u: number, v: number): [number, number] => [u * UE[0] + v * VE[0], u * UE[1] + v * VE[1]]
const W3 = (E: number, N: number, y: number) => new THREE.Vector3(E, y, -N)
const at = (u: number, v: number, y: number) => {
  const [E, N] = uv2en(u, v)
  return W3(E, N, y)
}

function decodeB64(b64: string): Uint8Array {
  const s = atob(b64)
  const a = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i)
  return a
}

// Two scan glitches: a floating blob beside the NW shrub bed, a dark lump past the compost (scan x/z, metres).
const GLITCH = [
  { x: -10.4, z: 7.8, r: 2.4, ymin: -0.8 },
  { x: 9.8, z: 16.3, r: 1.9, ymin: -99 },
]
function dropArtifacts(g: THREE.BufferGeometry) {
  const p = g.attributes.position
  const idx = g.index
  if (!idx) return
  const keep: number[] = []
  for (let f = 0; f < idx.count; f += 3) {
    const a = idx.getX(f)
    const b = idx.getX(f + 1)
    const c = idx.getX(f + 2)
    const cx = (p.getX(a) + p.getX(b) + p.getX(c)) / 3
    const cy = (p.getY(a) + p.getY(b) + p.getY(c)) / 3
    const cz = (p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3
    if (GLITCH.some(q => Math.hypot(cx - q.x, cz - q.z) < q.r && cy > q.ymin)) continue
    keep.push(a, b, c)
  }
  g.setIndex(keep)
}

/** Ground classes in terrain.json that are tree canopy (the woods, big trees, the hedge line). */
const CANOPY = new Set([1, 2, 3])
/** Class 4 is mixed shrubs and small trees: canopy only where it stands this far above the ground. */
const SHRUB_LIFT = 1.5

/** Row-major grid of the same size as the terrain, built from per-cell values. */
function gridGeometry(T: TerrainFile, height: (k: number) => number, color?: (k: number) => THREE.Color): THREE.BufferGeometry {
  const pos = new Float32Array(T.W * T.H * 3)
  const col = color ? new Float32Array(T.W * T.H * 3) : null
  for (let i = 0; i < T.H; i++)
    for (let j = 0; j < T.W; j++) {
      const k = i * T.W + j
      const E = T.E0 + (j + 0.5) * T.res
      const N = T.N1 - (i + 0.5) * T.res
      pos.set([E, height(k), -N], k * 3)
      if (col && color) {
        const c = color(k)
        col.set([c.r, c.g, c.b], k * 3)
      }
    }
  const idx: number[] = []
  for (let i = 0; i < T.H - 1; i++)
    for (let j = 0; j < T.W - 1; j++) {
      const a = i * T.W + j
      const b = a + 1
      const c = a + T.W
      const d = c + 1
      idx.push(a, c, b, b, c, d)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

/**
 * Bare-earth heights: canopy cells take the ground height spread in from their open neighbours,
 * so the woods sit on a forest floor instead of a 16 m plateau with sheer sides.
 */
export function bareEarth(W: number, H: number, top: Float32Array, canopy: Uint8Array): Float32Array {
  const out = Float32Array.from(top)
  let known = Uint8Array.from(canopy, c => (c ? 0 : 1))
  let left = known.reduce((n, v) => n + (v ? 0 : 1), 0)
  while (left > 0) {
    const next = Uint8Array.from(known)
    let filled = 0
    for (let i = 0; i < H; i++)
      for (let j = 0; j < W; j++) {
        const k = i * W + j
        if (known[k]) continue
        let sum = 0
        let n = 0
        for (const [ok, nb] of [
          [j > 0, k - 1],
          [j < W - 1, k + 1],
          [i > 0, k - W],
          [i < H - 1, k + W],
        ] as const)
          if (ok && known[nb]) {
            sum += out[nb]
            n++
          }
        if (!n) continue
        out[k] = sum / n
        next[k] = 1
        filled++
      }
    if (!filled) break
    known = next
    left -= filled
  }
  return out
}

/** Small repeatable hash in [0, 1) so the woods look the same on every load. */
const hash = (a: number, b: number) => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453
  return s - Math.floor(s)
}

/**
 * The canopy as rounded tree crowns on the forest floor, one every few metres, sized from the
 * height model. They see through to the sky between them instead of forming a solid wall.
 */
function addWoods(T: TerrainFile, top: Float32Array, earth: Float32Array, canopy: Uint8Array, scene: THREE.Scene) {
  const step = Math.max(1, Math.round(3 / T.res))
  const spots: { E: number; N: number; g: number; h: number }[] = []
  for (let i = 0; i < T.H; i += step)
    for (let j = 0; j < T.W; j += step) {
      const ii = Math.min(T.H - 1, i + Math.floor(hash(i, j) * step))
      const jj = Math.min(T.W - 1, j + Math.floor(hash(j, i) * step))
      const k = ii * T.W + jj
      if (!canopy[k]) continue
      const h = top[k] - earth[k]
      if (h < 1.5) continue
      spots.push({ E: T.E0 + (jj + 0.5) * T.res, N: T.N1 - (ii + 0.5) * T.res, g: earth[k], h })
    }
  if (!spots.length) return
  const crowns = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 2),
    new THREE.MeshLambertMaterial({ color: '#ffffff' }),
    spots.length,
  )
  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.12, 0.2, 1, 6).translate(0, 0.5, 0),
    new THREE.MeshLambertMaterial({ color: '#4a3b2c' }),
    spots.length,
  )
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const tint = new THREE.Color()
  const greens = ['#4d6a3c', '#45633a', '#5a7444', '#3f5a36'].map(c => new THREE.Color(c))
  spots.forEach(({ E, N, g, h }, n) => {
    const r = Math.min(4.5, Math.max(1.6, h * 0.28)) * (0.85 + hash(E, N) * 0.3)
    const ry = Math.min(r * 1.25, h * 0.45)
    const cy = g + h - ry
    m.compose(W3(E, N, cy), q, new THREE.Vector3(r, ry, r))
    crowns.setMatrixAt(n, m)
    tint.copy(greens[n % greens.length]).offsetHSL(0, 0, (hash(N, E) - 0.5) * 0.06)
    crowns.setColorAt(n, tint)
    m.compose(W3(E, N, g), q, new THREE.Vector3(1, Math.max(0.5, cy - g), 1))
    trunks.setMatrixAt(n, m)
  })
  // Shadows come from the hidden canopy surface, so the crowns only receive.
  crowns.receiveShadow = true
  trunks.receiveShadow = true
  crowns.name = 'woods'
  scene.add(crowns, trunks)
}

function buildTerrain(T: TerrainFile, scene: THREE.Scene): THREE.Mesh {
  const yb = new Int16Array(decodeB64(T.y).buffer)
  const cb = decodeB64(T.c)
  const n = T.W * T.H
  const top = new Float32Array(n)
  for (let k = 0; k < n; k++) top[k] = yb[k] / 100

  // Which cells are canopy. Shrub cells count when they stand well above the open ground.
  let openSum = 0
  let openN = 0
  for (let k = 0; k < n; k++)
    if (cb[k] === 0) {
      openSum += top[k]
      openN++
    }
  const lawn = openN ? openSum / openN : 0
  const canopy = new Uint8Array(n)
  for (let k = 0; k < n; k++) canopy[k] = CANOPY.has(cb[k]) || (cb[k] === 4 && top[k] > lawn + SHRUB_LIFT) ? 1 : 0
  const earth = bareEarth(T.W, T.H, top, canopy)

  const PAL: Record<number, string> = { 0: '#7d9566', 1: '#4d6a3c', 2: '#6a8448', 3: '#3b5a4c', 4: '#2f4b36', 5: '#8f9497' }
  const pal: Record<number, THREE.Color> = {}
  for (const [k, v] of Object.entries(PAL)) pal[Number(k)] = new THREE.Color(v)
  const floor = new THREE.Color('#55663f')
  const ground = new THREE.Mesh(
    gridGeometry(T, k => earth[k], k => (canopy[k] ? floor : (pal[cb[k]] ?? pal[0]))),
    new THREE.MeshLambertMaterial({ vertexColors: true }),
  )
  ground.castShadow = true
  ground.receiveShadow = true
  ground.name = 'terrain'
  scene.add(ground)

  // The true canopy surface still casts the shadows, unseen, so the sun study is unchanged.
  const shade = new THREE.Mesh(
    gridGeometry(T, k => top[k]),
    new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
  )
  shade.castShadow = true
  scene.add(shade)

  addWoods(T, top, earth, canopy, scene)

  // The tree beside the shed: crown with a clear trunk below 4 m (unconfirmed).
  const crown = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshLambertMaterial({ color: '#5d7a44' }))
  crown.scale.set(5, 5.6, 5)
  crown.position.copy(W3(-19, 3.5, T.t11g + 9.6))
  crown.castShadow = true
  crown.receiveShadow = true
  scene.add(crown)
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 4.2, 10), new THREE.MeshLambertMaterial({ color: '#5b4a3a' }))
  trunk.position.copy(W3(-19, 3.5, T.t11g + 2.1))
  trunk.castShadow = true
  scene.add(trunk)

  // Invisible shadow casters for the shed and back border (the scan only caught their lower parts).
  const box = new THREE.BoxGeometry(T.res, 1, T.res)
  const inv = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false })
  const im = new THREE.InstancedMesh(box, inv, T.casters.length)
  const M = new THREE.Matrix4()
  T.casters.forEach(([E, N, g0, h], k) => {
    M.makeScale(1, h, 1).setPosition(E, g0 + h / 2, -N)
    im.setMatrixAt(k, M)
  })
  im.castShadow = true
  scene.add(im)
  return ground
}

export function createWalk(canvas: HTMLCanvasElement, data: WalkData, opts: WalkOptions): Walk {
  const T = data.terrain
  const model = makeModel(data.dsm)
  const reduce = opts.reducedMotion ?? false
  const cleanups: (() => void)[] = []
  const listen = <K extends keyof WindowEventMap>(target: Window, type: K, fn: (e: WindowEventMap[K]) => void) => {
    target.addEventListener(type, fn)
    cleanups.push(() => target.removeEventListener(type, fn))
  }
  let disposed = false

  // ---------- renderer / scene ----------
  // Antialiasing comes from SMAA in the post chain, so the canvas itself skips MSAA.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, stencil: false, preserveDrawingBuffer: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.outputColorSpace = THREE.SRGBColorSpace
  const scene = new THREE.Scene()
  const fogColor = new THREE.Color(opts.sky ?? '#dfe6ea')
  scene.fog = new THREE.Fog(fogColor, 90, 320)
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 800)

  // Physical (Preetham) sky driven by the real sun position: dawn glow, blue noon, dusk.
  const skyDome = new Sky()
  skyDome.scale.setScalar(5000)
  skyDome.frustumCulled = false
  const skyMat = skyDome.material as THREE.ShaderMaterial
  skyMat.uniforms.exposure = { value: 0.45 }
  skyMat.fragmentShader = skyMat.fragmentShader
    .replace('void main() {', 'uniform float exposure;\nvoid main() {')
    .replace('gl_FragColor = vec4( retColor, 1.0 );', 'gl_FragColor = vec4( retColor * exposure, 1.0 );')
  skyMat.uniforms.turbidity.value = 6
  skyMat.uniforms.rayleigh.value = 1.6
  skyMat.uniforms.mieCoefficient.value = 0.004
  skyMat.uniforms.mieDirectionalG.value = 0.82
  scene.add(skyDome)
  const hemi = new THREE.HemisphereLight(0xeef4ff, 0x5b6b4b, 1.15)
  scene.add(hemi)
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.0)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  const sc = sun.shadow.camera
  sc.left = -48
  sc.right = 48
  sc.top = 48
  sc.bottom = -48
  sc.near = 1
  sc.far = 400
  sun.shadow.bias = -0.0006
  sun.shadow.normalBias = 0.04
  const CENTER = at(-4, -13, -1)
  sun.target.position.copy(CENTER)
  scene.add(sun, sun.target)

  const terrain = buildTerrain(T, scene)

  // ---------- post: ambient occlusion, gentle bloom on the sun, filmic tone mapping ----------
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType })
  composer.addPass(new RenderPass(scene, camera))
  const small = Math.min(window.innerWidth, window.innerHeight) < 700
  const ao = new N8AOPostPass(scene, camera, canvas.clientWidth || 1, canvas.clientHeight || 1)
  ao.setQualityMode(small ? 'Performance' : 'Medium')
  ao.configuration.aoRadius = 2.2
  ao.configuration.distanceFalloff = 1.2
  ao.configuration.intensity = 2.6
  ao.configuration.halfRes = small
  ao.configuration.gammaCorrection = false
  composer.addPass(ao)
  composer.addPass(
    new EffectPass(
      camera,
      new BloomEffect({ intensity: 0.55, luminanceThreshold: 0.92, luminanceSmoothing: 0.2, mipmapBlur: true }),
      new ToneMappingEffect({ mode: ToneMappingMode.AGX }),
      new VignetteEffect({ offset: 0.32, darkness: 0.42 }),
      new SMAAEffect(),
    ),
  )

  // ---------- beds: pick boxes and name tags ----------
  const pickMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
  const beds: { id: string; mesh: THREE.Mesh; top: THREE.Vector3; tag?: HTMLButtonElement }[] = []
  for (const b of T.beds) {
    const [E, N] = uv2en(b.u, b.v)
    const w = b.W ?? b.d ?? 1
    const l = b.L ?? b.d ?? 1
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.7, l), pickMat)
    m.position.copy(W3(E, N, b.g + 0.35))
    m.rotation.y = -PHI * RAD
    m.userData.id = b.id
    scene.add(m)
    let tag: HTMLButtonElement | undefined
    if (opts.labels) {
      tag = document.createElement('button')
      tag.type = 'button'
      tag.className = 'walk-tag'
      const pill = document.createElement('span')
      pill.textContent = b.id
      tag.appendChild(pill)
      tag.setAttribute('aria-label', `Bed ${b.id}: open in Plan and sun`)
      tag.addEventListener('click', e => {
        e.stopPropagation()
        opts.onBedClick(b.id)
      })
      opts.labels.appendChild(tag)
    }
    beds.push({ id: b.id, mesh: m, top: W3(E, N, b.g + 1.0), tag })
  }
  const pickables: THREE.Object3D[] = [...beds.map(b => b.mesh), terrain]

  // ---------- the scan ----------
  const scanGroup = new THREE.Group()
  scanGroup.rotation.y = -PHI * RAD
  scene.add(scanGroup)
  const scanMeshes: THREE.Mesh[] = []
  let splat: SplatLayer | null = null
  let splatReady = false
  // Once both the mesh and the splat are in, the splat takes over the look and the mesh goes unseen.
  const swapToSplat = () => {
    if (!splat || !splatReady || !scanMeshes.length || disposed) return
    for (const o of scanMeshes) o.parent!.add(ghostScanMesh(o, SPLAT_SHADOW))
    splat.object.visible = true
  }
  if (data.splatUrl) {
    splat = loadSplat(data.splatUrl, -PHI * RAD, {
      ready: () => {
        splatReady = true
        swapToSplat()
      },
      // The scan mesh stays as it is; the walkthrough works without the splat.
      error: e => console.warn('splat: failed to load, keeping the scan mesh', e),
    })
    splat.object.visible = false
    scene.add(splat.object)
  }
  new GLTFLoader().load(
    data.sceneUrl,
    gltf => {
      if (disposed) {
        disposeTree(gltf.scene)
        return
      }
      gltf.scene.traverse(o => {
        if (!(o instanceof THREE.Mesh)) return
        dropArtifacts(o.geometry)
        if (!o.geometry.attributes.normal) o.geometry.computeVertexNormals()
        const old = o.material as THREE.MeshStandardMaterial
        o.material = new THREE.MeshLambertMaterial({ map: old.map, side: THREE.DoubleSide })
        old.dispose()
        o.castShadow = true
        o.receiveShadow = true
        pickables.push(o)
        scanMeshes.push(o)
      })
      scanGroup.add(gltf.scene)
      swapToSplat()
      setView('overview', true)
      opts.onLoaded?.()
    },
    xhr => {
      if (!disposed && xhr.total) opts.onProgress?.(xhr.loaded / xhr.total)
    },
    () => {
      if (!disposed) opts.onError?.()
    },
  )

  // ---------- cameras: orbit views + walk ----------
  const controls = new OrbitControls(camera, canvas)
  controls.enableDamping = true
  controls.maxPolarAngle = Math.PI * 0.495
  controls.minDistance = 3
  controls.maxDistance = 160
  const VIEWS: Record<ViewName, { pos: THREE.Vector3; tgt: THREE.Vector3 }> = {
    overview: { pos: at(9, -1, 27), tgt: at(-3, -13, -1) },
    house: { pos: at(-4, 0, 6), tgt: at(-3, -14, -1.2) },
    shed: { pos: at(-17, -11, 2.6), tgt: at(4, -13, -0.6) },
    walk: { pos: at(-13.6, -12.9, 0.6), tgt: at(0, -12.9, 0.6) },
  }
  let mode: 'orbit' | 'walk' = 'orbit'
  let yaw = 0
  let pitch = 0
  let anim: { p0: THREE.Vector3; pos: THREE.Vector3; t0?: THREE.Vector3; tgt?: THREE.Vector3; dur: number; s: number; walk?: boolean } | null = null
  const ray = new THREE.Raycaster()
  const down = new THREE.Vector3(0, -1, 0)
  const groundY = (x: number, z: number): number => {
    ray.set(new THREE.Vector3(x, 60, z), down)
    const hit = ray.intersectObjects(pickables.filter(o => !o.userData.id), false)[0]
    return hit ? hit.point.y : -1
  }

  function setView(k: ViewName, instant = false, durationMs = 900) {
    const v = VIEWS[k]
    const pos = v.pos.clone()
    const tgt = v.tgt.clone()
    if (k === 'walk') {
      pos.y = groundY(pos.x, pos.z) + 1.65
      tgt.y = pos.y - 0.25
      mode = 'walk'
      controls.enabled = false
      const d = tgt.clone().sub(pos)
      yaw = Math.atan2(-d.x, -d.z)
      pitch = Math.atan2(d.y, Math.hypot(d.x, d.z))
    } else {
      mode = 'orbit'
      controls.enabled = true
    }
    const t0 = mode === 'orbit' ? controls.target.clone() : tgt.clone()
    anim = { p0: camera.position.clone(), t0, pos, tgt, dur: instant || reduce ? 0 : durationMs, s: performance.now() }
  }

  // Walk input: drag to look, tap to walk there (or open a bed), WASD / arrows to move.
  let drag: { x: number; y: number; moved: boolean; yaw: number; pitch: number } | null = null
  const onDown = (e: PointerEvent) => {
    stopStill()
    drag = { x: e.clientX, y: e.clientY, moved: false, yaw, pitch }
  }
  canvas.addEventListener('pointerdown', onDown)
  cleanups.push(() => canvas.removeEventListener('pointerdown', onDown))
  listen(window, 'pointermove', e => {
    if (!drag) return
    const dx = e.clientX - drag.x
    const dy = e.clientY - drag.y
    if (Math.hypot(dx, dy) > 5) drag.moved = true
    if (mode === 'walk' && drag.moved) {
      yaw = drag.yaw + dx * 0.004
      pitch = Math.max(-1.2, Math.min(1.2, drag.pitch + dy * 0.004))
    }
  })
  listen(window, 'pointerup', e => {
    const d = drag
    drag = null
    if (!d || d.moved) return
    tap(e)
  })
  function tap(e: PointerEvent) {
    const r = canvas.getBoundingClientRect()
    const p = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
    ray.setFromCamera(p, camera)
    const hits = ray.intersectObjects(pickables, false)
    if (!hits.length) return
    const bedHit = hits.find(h => h.object.userData.id)
    if (bedHit && (hits[0].object.userData.id || bedHit.distance - hits[0].distance < 0.6)) {
      opts.onBedClick(bedHit.object.userData.id as string)
      return
    }
    if (mode === 'walk') {
      const g = hits.find(h => !h.object.userData.id) ?? hits[0]
      const tgt = g.point.clone()
      if (tgt.distanceTo(camera.position) > 40) return
      walkTo(new THREE.Vector3(tgt.x, 0, tgt.z).add(new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(1.2)))
    }
  }
  function walkTo(pos: THREE.Vector3) {
    pos.y = groundY(pos.x, pos.z) + 1.65
    anim = { p0: camera.position.clone(), pos, dur: reduce ? 0 : 700, s: performance.now(), walk: true }
  }
  const keys: Record<string, boolean> = {}
  const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)
  listen(window, 'keydown', e => {
    if (typing(e.target)) return
    const k = e.key.toLowerCase()
    keys[k] = true
    if (mode === 'walk' && ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) stopStill()
  })
  listen(window, 'keyup', e => {
    keys[e.key.toLowerCase()] = false
  })
  listen(window, 'blur', () => {
    for (const k in keys) keys[k] = false
  })
  const forwardOf = () => new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw))
  const rightOf = () => new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw))
  function walkKeys(dt: number) {
    if (mode !== 'walk') return
    let f = 0
    let s = 0
    if (keys['w'] || keys['arrowup']) f += 1
    if (keys['s'] || keys['arrowdown']) f -= 1
    if (keys['a'] || keys['arrowleft']) s -= 1
    if (keys['d'] || keys['arrowright']) s += 1
    if (!f && !s) return
    const sp = 2.2 * dt
    camera.position.addScaledVector(forwardOf(), f * sp).addScaledVector(rightOf(), s * sp)
    camera.position.y = groundY(camera.position.x, camera.position.z) + 1.65
  }

  // ---------- sun ----------
  let day: [number, number, number] = [2027, 6, 21]
  let minutes = 10 * 60
  let playing = false
  let playAcc = 0
  function updateSun() {
    const [x, y, z] = sunDirection(day[0], day[1], day[2], minutes, model.lat, model.lon)
    const altDeg = Math.asin(y) / RAD
    // Keep the light just above the horizon so shadows stay defined at dawn and dusk.
    const alt = Math.max(altDeg, 0.5) * RAD
    const h = Math.hypot(x, z) || 1
    const dir = new THREE.Vector3((x / h) * Math.cos(alt), Math.sin(alt), (z / h) * Math.cos(alt))
    sun.position.copy(CENTER).addScaledVector(dir, 150)
    const k = Math.min(1, Math.max(0, altDeg / 12))
    sun.intensity = 3.4 * k
    hemi.intensity = 0.55 + 0.45 * k
    sun.color.setHSL(0.1, 0.9, 0.55 + 0.4 * k)
    // The sky uses the true direction, so it keeps glowing after the light is clamped at the horizon.
    skyMat.uniforms.sunPosition.value.set(x, y, z)
    // Fog and sky fill follow the time of day: night blue, warm low sun, pale midday haze.
    const night = Math.min(1, Math.max(0, -altDeg / 8))
    fogColor.lerpColors(DUSK_HAZE, DAY_HAZE, k).lerp(NIGHT_HAZE, night)
    hemi.color.lerpColors(DUSK_FILL, DAY_FILL, k)
    splat?.tint.lerpColors(SPLAT_DUSK, SPLAT_DAY, k).lerp(SPLAT_NIGHT, night)
  }
  // ---------- path-traced still ----------
  let tracer: PathTrace | null = null
  let still = false
  let stillShown = -1
  let stillAt = 0
  function renderStill() {
    if (disposed) return
    stop()
    if (anim) {
      camera.position.copy(anim.pos)
      if (mode === 'orbit' && anim.tgt) controls.target.copy(anim.tgt)
      anim = null
    }
    if (mode === 'walk') camera.lookAt(v3.copy(camera.position).add(look))
    else controls.update()
    tracer ??= createPathTrace({ renderer, scene, camera, sky: skyDome, sun, rasterize: () => composer.render(0) })
    tracer.start()
    still = true
    stillShown = -1
    opts.onStill?.(0)
  }
  function stopStill() {
    if (!still) return
    still = false
    opts.onStill?.(null)
  }

  function stop() {
    if (!playing) return
    playing = false
    opts.onPlayingChange?.(false)
  }

  // ---------- loop ----------
  const resize = () => {
    stopStill()
    const w = canvas.clientWidth || 1
    const h = canvas.clientHeight || 1
    renderer.setSize(w, h, false)
    composer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
  }
  const ro = new ResizeObserver(resize)
  ro.observe(canvas)
  resize()
  const v3 = new THREE.Vector3()
  const look = new THREE.Vector3()
  let last = performance.now()
  let raf = 0
  function frame(now: number) {
    if (disposed) return
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    if (anim) {
      const p = anim.dur ? Math.min(1, (now - anim.s) / anim.dur) : 1
      const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2
      camera.position.lerpVectors(anim.p0, anim.pos, e)
      if (!anim.walk && mode === 'orbit' && anim.t0 && anim.tgt) controls.target.lerpVectors(anim.t0, anim.tgt, e)
      if (p >= 1) {
        if (mode === 'orbit' && !anim.walk && anim.tgt) controls.target.copy(anim.tgt)
        anim = null
      }
    }
    walkKeys(dt)
    look.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch))
    // The traced still holds the camera exactly where it was, so orbit damping waits.
    if (still) {
      /* camera frozen */
    } else if (mode === 'walk') camera.lookAt(v3.copy(camera.position).add(look))
    else controls.update(dt) // dt keeps auto-rotate the same speed at any frame rate
    if (playing) {
      playAcc += dt
      if (playAcc > (reduce ? 0.4 : 0.06)) {
        playAcc = 0
        minutes = Math.min(DAY_END, minutes + (reduce ? 30 : 5))
        updateSun()
        opts.onTime?.(minutes)
        if (minutes >= DAY_END) stop()
      }
    }
    // Compass: the needle points to true north on screen.
    if (opts.needle) {
      camera.getWorldDirection(v3)
      const head = Math.atan2(v3.x, -v3.z)
      opts.needle.setAttribute('transform', `rotate(${-head / RAD})`)
    }
    // Bed tags follow their beds. Nearer beds claim their spot first, so a far tag that would sit on
    // a near one (or under the view's own controls, marked data-walk-ui) is hidden rather than piled up.
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    if (opts.labels) {
      const box = opts.labels.getBoundingClientRect()
      const blocked = [...(opts.labels.parentElement?.querySelectorAll<HTMLElement>('[data-walk-ui]') ?? [])].map(
        el => {
          const r = el.getBoundingClientRect()
          return { l: r.left - box.left - 24, r: r.right - box.left + 24, t: r.top - box.top - 14, b: r.bottom - box.top + 14 }
        },
      )
      const placed: { x: number; y: number }[] = []
      const order = beds
        .filter(b => b.tag)
        .map(b => ({ b, d: camera.position.distanceTo(b.top) }))
        .sort((p, q) => p.d - q.d)
      for (const { b, d } of order) {
        const tag = b.tag!
        v3.copy(b.top).project(camera)
        const x = ((v3.x + 1) / 2) * w
        const y = ((1 - v3.y) / 2) * h
        const hide =
          v3.z > 1 ||
          v3.z < -1 ||
          d > 70 ||
          blocked.some(k => x > k.l && x < k.r && y > k.t && y < k.b) ||
          placed.some(p => Math.abs(p.x - x) < 34 && Math.abs(p.y - y) < 22)
        if (hide) {
          tag.style.display = 'none'
          continue
        }
        placed.push({ x, y })
        tag.style.display = ''
        tag.style.left = `${x}px`
        tag.style.top = `${y}px`
      }
    }
    if (still && tracer) {
      // Past the cap the last frame stays on the canvas (preserveDrawingBuffer) and the GPU idles.
      if (stillShown < STILL_SAMPLES) {
        const n = tracer.sample()
        if (n !== stillShown && (now - stillAt > 200 || n >= STILL_SAMPLES)) {
          stillAt = now
          opts.onStill?.(Math.min(n, STILL_SAMPLES))
        }
        stillShown = n
      }
    } else {
      splat?.update()
      composer.render(dt)
    }
    raf = requestAnimationFrame(frame)
  }

  updateSun()
  setView('overview', true)
  raf = requestAnimationFrame(frame)

  return {
    setTime(y, m, d, mins) {
      stopStill()
      day = [y, m, d]
      minutes = Math.max(DAY_START, Math.min(DAY_END, mins))
      updateSun()
    },
    play() {
      if (playing) return
      if (minutes >= DAY_END) minutes = DAY_START
      stopStill()
      playing = true
      playAcc = 0
      updateSun()
      opts.onTime?.(minutes)
      opts.onPlayingChange?.(true)
    },
    stop,
    renderStill,
    stopStill,
    setView(k, durationMs) {
      stopStill()
      setView(k, false, durationMs)
    },
    setAutoRotate(degreesPerSecond) {
      // OrbitControls' speed 1 is one turn every 60 s, i.e. 6° a second.
      controls.autoRotate = !reduce && degreesPerSecond !== 0
      controls.autoRotateSpeed = degreesPerSecond / 6
    },
    step(forward, right) {
      stopStill()
      if (mode !== 'walk') setView('walk', true)
      const pos = camera.position.clone().addScaledVector(forwardOf(), forward).addScaledVector(rightOf(), right)
      walkTo(pos)
    },
    dispose() {
      if (disposed) return
      disposed = true
      playing = false
      cancelAnimationFrame(raf)
      ro.disconnect()
      for (const c of cleanups) c()
      controls.dispose()
      for (const b of beds) b.tag?.remove()
      composer.dispose()
      tracer?.dispose()
      if (splat) scene.remove(splat.object)
      splat?.dispose()
      disposeTree(scene)
      sun.dispose()
      renderer.renderLists.dispose()
      renderer.dispose()
    },
  }
}

/** Frees every geometry, material and texture under `root`. */
function disposeTree(root: THREE.Object3D) {
  root.traverse(o => {
    const mesh = o as THREE.Mesh
    if (mesh.geometry) mesh.geometry.dispose()
    const mats = mesh.material ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : []
    for (const m of mats) {
      for (const v of Object.values(m)) if (v instanceof THREE.Texture) v.dispose()
      m.dispose()
    }
    if (o instanceof THREE.InstancedMesh) o.dispose()
  })
}
