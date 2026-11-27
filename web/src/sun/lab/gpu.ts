// The shadow model on the GPU. Every pixel of the DSM grid marches towards the sun
// through the obstacle field (the same march as sunlit() in ../shadow.ts) for a batch
// of sun samples, and adds the weighted result to a running total. Ping-pong float
// targets keep full precision; batches let a month of samples accumulate over a few
// frames without blocking the page.
import * as THREE from 'three'
import type { Field } from './field'
import type { SunSample } from './samples'

const MARCH = /* glsl */ `
uniform highp sampler2D uField;
uniform float uE0, uN1, uRes, uZ, uMaxTop;
uniform int uW, uH;

vec4 cell(float x, float y, out bool inside) {
  int i = int(floor((uN1 - y) / uRes));
  int j = int(floor((x - uE0) / uRes));
  inside = !(i < 0 || j < 0 || i >= uH || j >= uW);
  return inside ? texelFetch(uField, ivec2(j, i), 0) : vec4(0.0);
}

vec2 centre() {
  return vec2(uE0 + (floor(gl_FragCoord.x) + 0.5) * uRes, uN1 - (floor(gl_FragCoord.y) + 0.5) * uRes);
}
`

const VERT = /* glsl */ `
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }
`

const ACCUM = /* glsl */ `
precision highp float;
${MARCH}
uniform highp sampler2D uPrev;
uniform highp sampler2D uSamples;
uniform int uOffset, uCount;
out vec4 outColor;

float sunlit(vec2 P, vec4 s, float leaf) {
  float T = 1.0;
  float dmax = min(160.0, (uMaxTop - uZ) / s.z);
  for (int k = 1; k < 4096; k++) {
    float d = float(k) * 0.35;
    if (d > dmax) break;
    bool inside;
    vec4 c = cell(P.x + s.x * d, P.y + s.y * d, inside);
    if (!inside) break;
    if (c.r <= 0.0) continue;
    float rz = uZ + d * s.z;
    if (rz < c.r && rz >= c.g) {
      float t = c.b < 0.0 ? leaf : c.b;
      if (t == 0.0) return 0.0;
      T = min(T, t);
    }
  }
  return T;
}

void main() {
  vec2 P = centre();
  float acc = texelFetch(uPrev, ivec2(gl_FragCoord.xy), 0).r;
  for (int k = 0; k < 64; k++) {
    if (k >= uCount) break;
    vec4 s = texelFetch(uSamples, ivec2(uOffset + k, 0), 0);
    float leaf = texelFetch(uSamples, ivec2(uOffset + k, 1), 0).r;
    acc += sunlit(P, s, leaf) * s.w;
  }
  outColor = vec4(acc, 0.0, 0.0, 1.0);
}
`

// Sky view factor for diffuse light: for 32 azimuths find the horizon each obstacle
// type raises, and take the share of an isotropic sky still visible from a flat bed.
// Opaque obstacles block fully; deciduous crowns and glass let uLeaf through.
const SVF = /* glsl */ `
precision highp float;
${MARCH}
uniform float uLeaf;
out vec4 outColor;

void main() {
  vec2 P = centre();
  float blocked = 0.0;
  const int DIRS = 32;
  for (int a = 0; a < DIRS; a++) {
    float az = (float(a) + 0.5) * 6.2831853 / float(DIRS);
    vec2 dir = vec2(sin(az), cos(az));
    float tOpaque = 0.0, tAll = 0.0;
    for (int k = 1; k < 320; k++) {
      float d = float(k) * 0.5;
      bool inside;
      vec4 c = cell(P.x + dir.x * d, P.y + dir.y * d, inside);
      if (!inside) break;
      if (c.r <= uZ) continue;
      float t = (c.r - uZ) / d;
      tAll = max(tAll, t);
      if (c.b == 0.0) tOpaque = max(tOpaque, t);
    }
    // sin²(atan t) = t² / (1 + t²): the share of a horizontal surface's sky below that horizon.
    float sOpaque = tOpaque * tOpaque / (1.0 + tOpaque * tOpaque);
    float sAll = tAll * tAll / (1.0 + tAll * tAll);
    blocked += sOpaque + (sAll - sOpaque) * (1.0 - uLeaf);
  }
  outColor = vec4(1.0 - blocked / float(DIRS), 0.0, 0.0, 1.0);
}
`

const BATCH = 64

export interface SunGpu {
  setField(f: Field): void
  /** Sets the samples to sum; call step() until it returns true. */
  start(samples: SunSample[]): void
  /** Runs up to `batches` batches; true when every sample is in. */
  step(batches?: number): boolean
  progress(): number
  /** The running total per cell, row 0 = northern edge. */
  read(): Float32Array
  skyView(leaf: number): Float32Array
  dispose(): void
}

export function createSunGpu(z = 0.5): SunGpu {
  const canvas = document.createElement('canvas')
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false })
  const gl = renderer.getContext() as WebGL2RenderingContext
  if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('This browser cannot render to float textures')

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const scene = new THREE.Scene()
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2))
  quad.frustumCulled = false
  scene.add(quad)

  // Spread into both materials, so they share these uniform objects and one write reaches both.
  const common = {
    uField: { value: null as THREE.DataTexture | null },
    uE0: { value: 0 },
    uN1: { value: 0 },
    uRes: { value: 0.5 },
    uZ: { value: z },
    uMaxTop: { value: 0 },
    uW: { value: 0 },
    uH: { value: 0 },
  }
  const accum = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: ACCUM,
    uniforms: {
      ...common,
      uPrev: { value: null },
      uSamples: { value: null },
      uOffset: { value: 0 },
      uCount: { value: 0 },
    },
  })
  const svf = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: SVF,
    uniforms: { ...common, uLeaf: { value: 0.1 } },
  })

  let field: Field | null = null
  let fieldTex: THREE.DataTexture | null = null
  let targets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget] | null = null
  let samplesTex: THREE.DataTexture | null = null
  let total = 0
  let done = 0
  let flip = 0

  const makeTarget = (W: number, H: number) =>
    new THREE.WebGLRenderTarget(W, H, {
      type: THREE.FloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
    })

  function clear(t: THREE.WebGLRenderTarget) {
    renderer.setRenderTarget(t)
    renderer.setClearColor(0x000000, 0)
    renderer.clear()
  }

  function readTarget(t: THREE.WebGLRenderTarget): Float32Array {
    const { W, H } = field!
    const rgba = new Float32Array(W * H * 4)
    renderer.readRenderTargetPixels(t, 0, 0, W, H, rgba)
    const out = new Float32Array(W * H)
    for (let c = 0; c < W * H; c++) out[c] = rgba[c * 4]
    return out
  }

  return {
    setField(f) {
      const resized = !field || field.W !== f.W || field.H !== f.H
      field = f
      if (resized || !fieldTex) {
        fieldTex?.dispose()
        fieldTex = new THREE.DataTexture(f.data, f.W, f.H, THREE.RGBAFormat, THREE.FloatType)
        fieldTex.minFilter = fieldTex.magFilter = THREE.NearestFilter
        targets?.forEach(t => t.dispose())
        targets = [makeTarget(f.W, f.H), makeTarget(f.W, f.H)]
      } else {
        ;(fieldTex.image as unknown as { data: Float32Array }).data = f.data
      }
      fieldTex.needsUpdate = true
      common.uE0.value = f.E0
      common.uN1.value = f.N1
      common.uRes.value = f.res
      common.uW.value = f.W
      common.uH.value = f.H
      common.uMaxTop.value = f.maxTop
      common.uField.value = fieldTex
    },

    start(samples) {
      if (!field || !targets) throw new Error('setField first')
      samplesTex?.dispose()
      const n = Math.max(1, samples.length)
      const data = new Float32Array(n * 2 * 4)
      samples.forEach((s, k) => {
        data.set([s.sx, s.sy, s.ta, s.weight], k * 4)
        data[(n + k) * 4] = s.leaf
      })
      samplesTex = new THREE.DataTexture(data, n, 2, THREE.RGBAFormat, THREE.FloatType)
      samplesTex.minFilter = samplesTex.magFilter = THREE.NearestFilter
      samplesTex.needsUpdate = true
      accum.uniforms.uSamples.value = samplesTex
      total = samples.length
      done = 0
      flip = 0
      clear(targets[0])
      clear(targets[1])
    },

    step(batches = 4) {
      if (!targets) return true
      quad.material = accum
      for (let b = 0; b < batches && done < total; b++) {
        const count = Math.min(BATCH, total - done)
        accum.uniforms.uPrev.value = targets[flip].texture
        accum.uniforms.uOffset.value = done
        accum.uniforms.uCount.value = count
        renderer.setRenderTarget(targets[1 - flip])
        renderer.render(scene, camera)
        flip = 1 - flip
        done += count
      }
      renderer.setRenderTarget(null)
      return done >= total
    },

    progress: () => (total ? done / total : 1),

    read() {
      if (!targets) return new Float32Array()
      return readTarget(targets[flip])
    },

    skyView(leaf) {
      if (!field) return new Float32Array()
      const t = makeTarget(field.W, field.H)
      svf.uniforms.uLeaf.value = leaf
      quad.material = svf
      renderer.setRenderTarget(t)
      renderer.render(scene, camera)
      const out = readTarget(t)
      renderer.setRenderTarget(null)
      t.dispose()
      return out
    },

    dispose() {
      targets?.forEach(t => t.dispose())
      fieldTex?.dispose()
      samplesTex?.dispose()
      accum.dispose()
      svf.dispose()
      renderer.dispose()
    },
  }
}
