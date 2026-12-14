// @mkkellogg/gaussian-splats-3d ships without type declarations; this covers the part the walkthrough uses.
declare module '@mkkellogg/gaussian-splats-3d' {
  import type { Group, Mesh, ShaderMaterial } from 'three'

  export const SceneRevealMode: { Default: 0; Gradual: 1; Instant: 2 }
  export const LogLevel: { None: 0; Error: 1; Warning: 2; Info: 3; Debug: 4 }

  export interface DropInViewerOptions {
    sharedMemoryForWorkers?: boolean
    gpuAcceleratedSort?: boolean
    integerBasedSort?: boolean
    antialiased?: boolean
    sceneRevealMode?: number
    logLevel?: number
    sphericalHarmonicsDegree?: number
  }

  export interface SplatSceneOptions {
    showLoadingUI?: boolean
    splatAlphaRemovalThreshold?: number
    position?: number[]
    rotation?: number[]
    scale?: number[]
    onProgress?(percent: number, label: string, stage: number): void
  }

  export class DropInViewer extends Group {
    constructor(options?: DropInViewerOptions)
    splatMesh: (Mesh & { material: ShaderMaterial }) | null
    addSplatScene(path: string, options?: SplatSceneOptions): Promise<void> & { abort?(): void }
    dispose(): Promise<void>
  }
}
