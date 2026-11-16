// The 3D walkthrough: terrain, beds, trees, the LiDAR scan, and the sun with shadows.
// Ported from site/walk.template.html; the inlined sun.js, dsm and terrain are now fetched data.
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { makeModel } from '../sun/shadow'
import { localToUtcMs, solarPosition } from '../sun/solar'

const RAD = Math.PI / 180
/** The bed frame's u axis bearing is 133°; the scan is turned 43° to match. */
const PHI = 43
const TH = 133 * RAD
const UE: [number, number] = [Math.sin(TH), Math.cos(TH)]
const VE: [number, number] = [Math.sin(TH - Math.PI / 2), Math.cos(TH - Math.PI / 2)]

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
  /** Jump instead of animating, and step the clock in half hours when playing. */
  reducedMotion?: boolean
  sky?: string
  outline?: string
}

export interface Walk {
  setTime(y: number, m: number, d: number, minutes: number): void
  play(): void
  stop(): void
  setView(view: ViewName): void
  /** Walk mode: move by whole steps (forward, right), for the on-screen pad. */
  step(forward: number, right: number): void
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

const uv2en = (u: number, v: number): [number, number] => [u * UE[0] + v * VE[0], u * UE[1] + v * VE[1]]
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

function buildTerrain(T: TerrainFile, scene: THREE.Scene): THREE.Mesh {
  const yb = new Int16Array(decodeB64(T.y).buffer)
  const cb = decodeB64(T.c)
  const pos = new Float32Array(T.W * T.H * 3)
  const col = new Float32Array(T.W * T.H * 3)
  const PAL: Record<number, string> = { 0: '#7d9566', 1: '#4d6a3c', 2: '#6a8448', 3: '#3b5a4c', 4: '#2f4b36', 5: '#8f9497' }
  const pal: Record<number, THREE.Color> = {}
  for (const [k, v] of Object.entries(PAL)) pal[Number(k)] = new THREE.Color(v)
  for (let i = 0; i < T.H; i++)
    for (let j = 0; j < T.W; j++) {
      const k = i * T.W + j
      const E = T.E0 + (j + 0.5) * T.res
      const N = T.N1 - (i + 0.5) * T.res
      pos.set([E, yb[k] / 100, -N], k * 3)
      const c = pal[cb[k]] ?? pal[0]
      col.set([c.r, c.g, c.b], k * 3)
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
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  const ground = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }))
  ground.castShadow = true
  ground.receiveShadow = true
  ground.name = 'terrain'
  scene.add(ground)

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
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.outputColorSpace = THREE.SRGBColorSpace
  const scene = new THREE.Scene()
  const sky = new THREE.Color(opts.sky ?? '#dfe6ea')
  scene.background = sky
  scene.fog = new THREE.Fog(sky, 90, 260)
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 800)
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
      })
      scanGroup.add(gltf.scene)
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

  function setView(k: ViewName, instant = false) {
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
    anim = { p0: camera.position.clone(), t0, pos, tgt, dur: instant || reduce ? 0 : 900, s: performance.now() }
  }

  // Walk input: drag to look, tap to walk there (or open a bed), WASD / arrows to move.
  let drag: { x: number; y: number; moved: boolean; yaw: number; pitch: number } | null = null
  const onDown = (e: PointerEvent) => {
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
    if (!typing(e.target)) keys[e.key.toLowerCase()] = true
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
    sun.intensity = 2.9 * k
    hemi.intensity = 0.5 + 0.3 * k
    sun.color.setHSL(0.1, 0.9, 0.55 + 0.4 * k)
  }
  function stop() {
    if (!playing) return
    playing = false
    opts.onPlayingChange?.(false)
  }

  // ---------- loop ----------
  const resize = () => {
    const w = canvas.clientWidth || 1
    const h = canvas.clientHeight || 1
    renderer.setSize(w, h, false)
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
    if (mode === 'walk') {
      look.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch))
      camera.lookAt(v3.copy(camera.position).add(look))
    } else controls.update()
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
    // Bed tags follow their beds.
    const w = canvas.clientWidth
    const h = canvas.clientHeight
    for (const b of beds) {
      if (!b.tag) continue
      v3.copy(b.top).project(camera)
      const d = camera.position.distanceTo(b.top)
      if (v3.z > 1 || v3.z < -1 || d > 70) {
        b.tag.style.display = 'none'
        continue
      }
      b.tag.style.display = ''
      b.tag.style.left = `${((v3.x + 1) / 2) * w}px`
      b.tag.style.top = `${((1 - v3.y) / 2) * h}px`
    }
    renderer.render(scene, camera)
    raf = requestAnimationFrame(frame)
  }

  updateSun()
  setView('overview', true)
  raf = requestAnimationFrame(frame)

  return {
    setTime(y, m, d, mins) {
      day = [y, m, d]
      minutes = Math.max(DAY_START, Math.min(DAY_END, mins))
      updateSun()
    },
    play() {
      if (playing) return
      if (minutes >= DAY_END) minutes = DAY_START
      playing = true
      playAcc = 0
      updateSun()
      opts.onTime?.(minutes)
      opts.onPlayingChange?.(true)
    },
    stop,
    setView(k) {
      setView(k)
    },
    step(forward, right) {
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
