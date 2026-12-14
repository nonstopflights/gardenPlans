import type { Plant } from './types'

export interface Counts {
  sown: number
  up: number
  failed: number
  out: number
}
export interface Activity extends Counts {
  date: string
  text: string
}
export const empty: Counts = { sown: 0, up: 0, failed: 0, out: 0 }

export function validCounts(c: Counts) {
  return (
    [c.sown, c.up, c.failed, c.out].every((n) => Number.isSafeInteger(n) && n >= 0) &&
    c.up + c.failed <= c.sown &&
    c.out <= c.up
  )
}

export function progress(p: Plant) {
  const { sown, up, failed, out } = p.activity?.[p.activity.length - 1] ?? empty
  const waiting = sown - up - failed
  const stage = !sown
    ? 'Planned'
    : failed === sown
      ? 'Failed'
      : out && out === up && !waiting
        ? 'In bed'
        : up
          ? 'Sprouted'
          : 'Sown'
  const attention =
    !sown && !p.seedsReady
      ? 'Check stock'
      : stage === 'Failed'
        ? 'Sow again'
        : failed && stage !== 'In bed'
          ? 'Review losses'
          : ''
  const summary = !sown
    ? attention || 'Seeds ready'
    : stage === 'Failed'
      ? 'All failed'
      : out
        ? out + ' planted'
        : up
          ? up + ' of ' + sown + ' up'
          : sown + ' sown'
  return { sown, up, failed, out, waiting, stage, attention, summary } as const
}

// PostgREST stores plain notes. Keep a versioned trailer at the wire boundary so
// notes remain editable, and a single existing RPC saves counts and plant together.
const marker = '\n\n[garden-activity-v1] '
export function encodePlant(p: Plant): Plant {
  const { activity, ...fields } = p
  if (!activity?.length && !p.seed) return fields
  return { ...fields, notes: (p.notes ?? '') + marker + JSON.stringify({ seed: p.seed, activity: activity ?? [] }) }
}
export function decodePlant(p: Plant): Plant {
  const notes = p.notes ?? ''
  const pos = notes.lastIndexOf(marker)
  if (pos < 0) return p
  try {
    const { activity, seed } = JSON.parse(notes.slice(pos + marker.length))
    if (
      Array.isArray(activity) &&
      (seed === undefined || typeof seed === 'string') &&
      activity.every((a) => a && typeof a.text === 'string' && /^\d{4}-\d\d-\d\d$/.test(a.date) && validCounts(a))
    )
      return { ...p, notes: notes.slice(0, pos), seed: p.seed ?? seed, activity }
  } catch {
    /* Preserve unrecognized notes verbatim. */
  }
  return p
}
