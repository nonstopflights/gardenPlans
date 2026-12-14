import type { ViewName } from '../walk/scene'

/** What the demo asks the walkthrough to do. Every field is optional; only the ones given change. */
export interface WalkCue {
  view?: ViewName
  /** Flight time for `view`, ms. */
  flyMs?: number
  /** Degrees a second around the orbit target; 0 stops. */
  orbit?: number
  month?: number
  minutes?: number
  /** Start (true) or stop (false) the day playing. */
  play?: boolean
}

type Listener = (cue: WalkCue) => void

const listeners = new Set<Listener>()
let last: WalkCue = {}

/**
 * A tiny channel from the demo director to the walkthrough. The walkthrough loads lazily, so the
 * latest cue is kept and replayed to a listener that subscribes late.
 */
export const demoBus = {
  cue(c: WalkCue) {
    last = { ...last, ...c }
    for (const l of listeners) l(c)
  },
  /** Forget the replay state (the demo ended or moved off the walkthrough). */
  reset() {
    last = {}
  },
  subscribe(l: Listener): () => void {
    listeners.add(l)
    return () => listeners.delete(l)
  },
  /** The cue a late subscriber should apply once its scene is ready. */
  pending(): WalkCue {
    return last
  },
}
