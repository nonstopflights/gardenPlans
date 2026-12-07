// The photoreal layer: a Gaussian splat of the garden drawn in place of the scan mesh.
// A splat's light is baked in at capture, so it cannot take the live sun. The scan mesh stays
// in the scene, unseen, to cast the sun's shadows and take clicks, and a shadow-only copy of it
// darkens the splat where those shadows fall. A tint follows the time of day.
import * as THREE from 'three'
import { DropInViewer, LogLevel, SceneRevealMode } from '@mkkellogg/gaussian-splats-3d'

export interface SplatLayer {
  /** Add to the scene; it holds the splat once loaded. */
  object: THREE.Object3D
  /** Multiplies the splat's (linear) colour. */
  tint: THREE.Color
  /** Call once a frame before rendering: patches the splat shader when its material appears. */
  update(): void
  dispose(): void
}

// The library writes the stored sRGB colour straight out; the live view renders linear into a
// half-float buffer and tone-maps at the end, so the colour is linearised here and tinted.
const FRAG_UNIFORM = 'uniform vec3 debugColor;'
const FRAG_OUT = 'gl_FragColor = vec4(color.rgb, opacity);'

export function loadSplat(
  url: string,
  rotationY: number,
  on: { progress?(fraction: number): void; ready(): void; error(e: unknown): void },
): SplatLayer {
  // Shared-memory sorting needs cross-origin isolation headers the app does not send.
  const viewer = new DropInViewer({
    sharedMemoryForWorkers: false,
    gpuAcceleratedSort: false,
    antialiased: true,
    sceneRevealMode: SceneRevealMode.Instant,
    logLevel: LogLevel.None,
  })
  const tint = new THREE.Color(1, 1, 1)
  let patched: THREE.ShaderMaterial | null = null
  let warned = false
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotationY)
  viewer
    .addSplatScene(url, {
      showLoadingUI: false,
      rotation: q.toArray(),
      onProgress: p => on.progress?.(Math.min(1, p / 100)),
    })
    .then(on.ready, on.error)

  return {
    object: viewer,
    tint,
    update() {
      const m = viewer.splatMesh?.material
      // The library briefly holds a material with no shader source while it builds; wait for it.
      // A throw here would stop the walkthrough's frame loop, so this only ever returns.
      if (!m || m === patched || typeof m.fragmentShader !== 'string') return
      patched = m
      if (!m.fragmentShader.includes(FRAG_OUT)) {
        if (!warned) console.warn('splat: shader output not found, colours stay unlinearised and untinted')
        warned = true
        return
      }
      m.uniforms.splatTint = { value: tint }
      m.fragmentShader = m.fragmentShader
        .replace(FRAG_UNIFORM, `${FRAG_UNIFORM}\nuniform vec3 splatTint;`)
        .replace(FRAG_OUT, 'gl_FragColor = vec4(pow(color.rgb, vec3(2.2)) * splatTint, opacity);')
      m.needsUpdate = true
    },
    dispose() {
      void viewer.dispose()
    },
  }
}

/**
 * Hides a scan mesh but keeps its work: it still casts shadows and takes clicks, and a
 * shadow-only twin draws the live sun's shadows over the splat. Returns the twin.
 */
export function ghostScanMesh(mesh: THREE.Mesh, shadowOpacity: number): THREE.Mesh {
  // It still writes depth, so it hides what stands behind it (and the shadows there), pushed a
  // touch back so splats lying on the surface are not clipped by it.
  const m = mesh.material as THREE.Material
  m.colorWrite = false
  m.polygonOffset = true
  m.polygonOffsetFactor = 1
  m.polygonOffsetUnits = 4
  // The path-traced still has no splat, so it keeps tracing the textured mesh.
  mesh.userData.trace = true
  const twin = new THREE.Mesh(
    mesh.geometry,
    new THREE.ShadowMaterial({
      opacity: shadowOpacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 4,
      side: THREE.DoubleSide,
    }),
  )
  twin.position.copy(mesh.position)
  twin.quaternion.copy(mesh.quaternion)
  twin.scale.copy(mesh.scale)
  twin.receiveShadow = true
  twin.castShadow = false
  // After the splat, which is transparent too and drawn in the same pass.
  twin.renderOrder = 10
  twin.userData.trace = false
  twin.raycast = () => {}
  return twin
}
