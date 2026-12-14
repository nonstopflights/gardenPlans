// A path-traced still of the current walkthrough view, refined a sample at a time on the GPU.
// The live scene keeps some tricks a path tracer would get wrong (invisible shadow casters, the
// sky shader, a hemisphere fill light, instanced trees), so the traced scene is a plain copy:
// visible meshes as standard materials, the sun as a directional light, and the sky as the
// environment that lights everything else.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { WebGLPathTracer } from 'three-gpu-pathtracer'

/** The sky is the only fill light in the traced view, so it is a little brighter than the dome looks. */
const SKY_LIGHT = 1.6

export interface PathTraceInputs {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  sky: THREE.Mesh
  sun: THREE.DirectionalLight
  /** Draws the normal real-time frame; shown until the first traced samples arrive. */
  rasterize(): void
}

export interface PathTrace {
  /** Rebuild lights and sky from the live scene and restart from sample zero. */
  start(): void
  /** One more sample; returns the sample count so far. */
  sample(): number
  dispose(): void
}

/** Whether a live mesh shows up on screen (not a pick box, shadow-only caster or the sky dome). */
function shows(o: THREE.Object3D, sky: THREE.Object3D): o is THREE.Mesh {
  if (!(o instanceof THREE.Mesh) || o === sky) return false
  let p: THREE.Object3D | null = o
  for (; p; p = p.parent) if (!p.visible) return false
  // The splat layer marks the hidden scan mesh to trace and its shadow overlay to skip.
  if (o.userData.trace === false) return false
  if (o.userData.trace === true) return true
  const m = o.material as THREE.Material
  if (Array.isArray(o.material) || m instanceof THREE.ShaderMaterial) return false
  if (!m.colorWrite || (m.transparent && m.opacity === 0)) return false
  return true
}

/** Item size for each attribute the tracer uses; anything else is dropped. Colour is RGBA because
 *  that is what the tracer fills in for meshes without one. */
const PLAIN: Record<string, number> = { position: 3, normal: 3, uv: 2, color: 4 }

/**
 * Rewrites a geometry as plain float32 arrays with fixed item sizes. The tracer merges all meshes
 * into one buffer sized from the first, so scan meshes with 8-bit or RGBA colours, or interleaved
 * data, would overflow it.
 */
function plain(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry()
  // Every mesh indexed: the tracer will not merge a mix of indexed and unindexed geometry.
  const n = g.getAttribute('position').count
  out.setIndex(new THREE.BufferAttribute(g.index ? Uint32Array.from(g.index.array) : Uint32Array.from({ length: n }, (_, i) => i), 1))
  for (const [name, size] of Object.entries(PLAIN)) {
    const a = g.getAttribute(name) as THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined
    if (!a) continue
    const arr = new Float32Array(a.count * size)
    for (let i = 0; i < a.count; i++) {
      arr[i * size] = a.getX(i)
      if (size > 1) arr[i * size + 1] = a.itemSize > 1 ? a.getY(i) : 0
      if (size > 2) arr[i * size + 2] = a.itemSize > 2 ? a.getZ(i) : 0
      if (size > 3) arr[i * size + 3] = a.itemSize > 3 ? a.getW(i) : 1
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size))
  }
  if (!out.getAttribute('normal')) out.computeVertexNormals()
  for (const grp of g.groups) out.addGroup(grp.start, grp.count, grp.materialIndex)
  g.dispose()
  return out
}

function toStandard(m: THREE.Material, vertexColors: boolean): THREE.MeshStandardMaterial {
  const src = m as THREE.MeshLambertMaterial
  return new THREE.MeshStandardMaterial({
    color: vertexColors ? 0xffffff : (src.color ?? new THREE.Color(0xffffff)),
    map: src.map ?? null,
    vertexColors: vertexColors || src.vertexColors,
    roughness: 1,
    metalness: 0,
    side: src.side,
  })
}

/** Bakes an instanced mesh into one plain mesh, with each instance's colour as vertex colour. */
function flattenInstances(o: THREE.InstancedMesh): THREE.Mesh {
  const base = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()
  for (const k of Object.keys(base.attributes)) if (k !== 'position' && k !== 'normal') base.deleteAttribute(k)
  const tint = (o.material as THREE.MeshLambertMaterial).color ?? new THREE.Color(1, 1, 1)
  const parts: THREE.BufferGeometry[] = []
  const m = new THREE.Matrix4()
  const c = new THREE.Color()
  for (let i = 0; i < o.count; i++) {
    o.getMatrixAt(i, m)
    const g = base.clone().applyMatrix4(m.premultiply(o.matrixWorld))
    if (o.instanceColor) o.getColorAt(i, c)
    else c.set(1, 1, 1)
    c.multiply(tint)
    const n = g.attributes.position.count
    const col = new Float32Array(n * 3)
    for (let v = 0; v < n; v++) col.set([c.r, c.g, c.b], v * 3)
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    parts.push(g)
  }
  base.dispose()
  const merged = mergeGeometries(parts) ?? new THREE.BufferGeometry()
  for (const p of parts) p.dispose()
  return new THREE.Mesh(plain(merged), toStandard(o.material as THREE.Material, true))
}

/** A copy of everything visible in the live scene, frozen in world space. */
function copyScene(live: THREE.Scene, sky: THREE.Object3D): THREE.Scene {
  live.updateMatrixWorld(true)
  const out = new THREE.Scene()
  live.traverse(o => {
    if (!shows(o, sky)) return
    let mesh: THREE.Mesh
    if (o instanceof THREE.InstancedMesh) mesh = flattenInstances(o)
    else {
      const g = plain(o.geometry.clone().applyMatrix4(o.matrixWorld))
      mesh = new THREE.Mesh(g, toStandard(o.material as THREE.Material, Boolean(g.attributes.color) && (o.material as THREE.MeshLambertMaterial).vertexColors))
    }
    out.add(mesh)
  })
  return out
}

/** Turns the linear traced image into the same AgX look the live view uses. */
function makeToneQuad(): FullScreenQuad {
  return new FullScreenQuad(
    new THREE.ShaderMaterial({
      uniforms: { map: { value: null } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `
        uniform sampler2D map;
        varying vec2 vUv;
        void main() {
          gl_FragColor = vec4(texture2D(map, vUv).rgb, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      depthTest: false,
      depthWrite: false,
    }),
  )
}

export function createPathTrace(p: PathTraceInputs): PathTrace {
  const { renderer, camera, sky, sun } = p
  let scene: THREE.Scene | null = null
  let env: THREE.WebGLCubeRenderTarget | null = null
  const light = new THREE.DirectionalLight()
  const lightTarget = new THREE.Object3D()
  light.target = lightTarget

  const tracer = new WebGLPathTracer(renderer)
  tracer.tiles.set(2, 2)
  tracer.minSamples = 2
  tracer.fadeDuration = 0
  tracer.bounces = 5
  tracer.filterGlossyFactor = 0.5
  // Draw at most about 1.25 device pixels per CSS pixel: sharp enough, and samples come twice as fast on retina.
  tracer.renderScale = Math.min(1, 1.25 / renderer.getPixelRatio())
  tracer.rasterizeSceneCallback = () => p.rasterize()
  const quad = makeToneQuad()
  tracer.renderToCanvasCallback = target => {
    ;(quad.material as THREE.ShaderMaterial).uniforms.map.value = target.texture
    const tm = renderer.toneMapping
    renderer.toneMapping = THREE.AgXToneMapping
    renderer.setRenderTarget(null)
    quad.render(renderer)
    renderer.toneMapping = tm
  }

  /** Renders the sky dome alone into a cube map; a new one each time so the tracer sees it changed. */
  function skyCube(): THREE.WebGLCubeRenderTarget {
    const rt = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType })
    const cam = new THREE.CubeCamera(1, 20000, rt)
    const only = new THREE.Scene()
    const parent = sky.parent
    only.add(sky)
    const tm = renderer.toneMapping
    renderer.toneMapping = THREE.NoToneMapping
    cam.update(renderer, only)
    renderer.toneMapping = tm
    parent?.add(sky)
    return rt
  }

  return {
    start() {
      if (!scene) {
        scene = copyScene(p.scene, sky)
        scene.add(light, lightTarget)
      }
      light.color.copy(sun.color)
      light.intensity = sun.intensity
      light.position.copy(sun.position)
      lightTarget.position.copy(sun.target.position)
      env?.dispose()
      env = skyCube()
      scene.environment = env.texture
      scene.background = env.texture
      scene.environmentIntensity = SKY_LIGHT
      scene.updateMatrixWorld(true)
      if (!tracer.scene || tracer.scene !== scene) tracer.setScene(scene, camera)
      else {
        tracer.setCamera(camera)
        tracer.updateLights()
        tracer.updateEnvironment()
      }
      tracer.reset()
    },
    sample() {
      tracer.renderSample()
      return tracer.samples
    },
    dispose() {
      // The tracer's own dispose assumes setScene finished at least once.
      try {
        tracer.dispose()
      } catch {
        // nothing was built yet
      }
      quad.dispose()
      ;(quad.material as THREE.Material).dispose()
      env?.dispose()
      scene?.traverse(o => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose()
          ;(o.material as THREE.Material).dispose()
        }
      })
    },
  }
}
