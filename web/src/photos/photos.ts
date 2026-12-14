import { useSyncExternalStore } from 'react'
import type { JournalEntry, Photo, Plant, Seed, Tray } from '../data/types'

/** Where the server serves a photo's file from (media/photos/ in the repo). */
export const photoUrl = (p: Photo): string => `/media/photos/${encodeURIComponent(p.file)}`

/** A seed's photos, oldest first. */
export function photosOf(seedId: string, photos: readonly Photo[]): Photo[] {
  return photos
    .filter(p => p.seed === seedId)
    .sort((a, b) => a.takenOn.localeCompare(b.takenOn) || a.id.localeCompare(b.id))
}

// ---------- the photo Adam picked, per seed ----------
// Kept in this browser until the server has a place for it.

const KEY = 'garden.photoChoices'
type Choices = Record<string, string>
let cache: Choices | null = null
const listeners = new Set<() => void>()

function read(): Choices {
  if (cache) return cache
  try {
    const raw = globalThis.localStorage?.getItem(KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : {}
    cache = parsed && typeof parsed === 'object' ? (parsed as Choices) : {}
  } catch {
    cache = {}
  }
  return cache
}

/** Saves the photo picked for a seed; null goes back to the automatic one. */
export function choosePhoto(seedId: string, photoId: string | null): void {
  const next = { ...read() }
  if (photoId === null) delete next[seedId]
  else next[seedId] = photoId
  cache = next
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(next))
  } catch {
    // Storage full or blocked: the pick still holds until the page reloads.
  }
  listeners.forEach(l => l())
}

function subscribe(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function usePhotoChoices(): Choices {
  return useSyncExternalStore(subscribe, read, read)
}

/** The photo to show for a seed: the one picked, else the oldest in the library. */
export function pickPhoto(
  seedId: string,
  photos: readonly Photo[],
  choices: Choices,
): { photo: Photo | undefined; picked: boolean } {
  const chosen = choices[seedId]
  const own = chosen ? photos.find(p => p.id === chosen) : undefined
  if (own) return { photo: own, picked: true }
  return { photo: photosOf(seedId, photos)[0], picked: false }
}

// ---------- which seeds a season crop names ----------

/** Words that name a kind of crop, not one variety ("Tomatoes until frost"). */
const GENERIC = new Set(['tomato', 'pepper', 'chile', 'onion', 'bulb', 'bean', 'beans', 'lettuce', 'squash', 'sunflower', 'mustard'])
/** Words too common to identify a seed on their own. */
const WEAK = new Set([
  'yellow', 'red', 'green', 'white', 'purple', 'common', 'early', 'heirloom', 'summer', 'golden', 'italian', 'english',
  'blend', 'hybrid', 'best', 'jumbo', 'improved', 'grande', 'sweet', 'utah', 'gourmet', 'premier', 'slow', 'bolt',
  'verde', 'broadleaf', 'double', 'dwarf', 'bunching',
])

export const normalize = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** A text word and its singular forms: tomatoes → tomatoe, tomato. */
function forms(word: string): string[] {
  const out = [word]
  if (word.endsWith('es')) out.push(word.slice(0, -2))
  if (word.endsWith('s')) out.push(word.slice(0, -1))
  return out
}

/** Words of a seed that can identify it in a crop line. */
export function keyWords(seed: Seed): string[] {
  const words = normalize(`${seed.name} ${seed.variety}`).split(' ')
  return [...new Set(words.filter(w => w.length >= 4 && !GENERIC.has(w) && !WEAK.has(w)))]
}

/**
 * The seeds a crop line names, in the order they are written. A seed found by one word only is
 * dropped when another seed was found by two words that include it ("Costoluto Genovese" is the
 * tomato, not Basil Genovese).
 */
export function seedsInText(text: string, seeds: readonly Seed[]): Seed[] {
  const words = normalize(text).split(' ').filter(w => w !== '')
  const at = new Map<string, number>()
  words.forEach((w, i) => {
    for (const f of forms(w)) if (!at.has(f)) at.set(f, i)
  })
  const found = seeds
    .map(seed => {
      const hits = keyWords(seed).filter(w => at.has(w))
      return { seed, hits, first: Math.min(...hits.map(w => at.get(w)!)) }
    })
    .filter(f => f.hits.length > 0)
  const strong = found.filter(f => f.hits.length >= 2)
  return found
    .filter(f => f.hits.length >= 2 || !strong.some(s => s.seed !== f.seed && s.hits.includes(f.hits[0]!)))
    .sort((a, b) => a.first - b.first)
    .map(f => f.seed)
}

// ---------- what a plant is doing ----------

export type Stage = 'Planned' | 'Sown' | 'Sprouted' | 'Failed'

/** A plant's stage from its tray cells: any up → Sprouted, any sown → Sown, all failed → Failed. */
export function stageOf(seedId: string | undefined, trays: readonly Tray[]): { stage: Stage; since?: string } {
  if (!seedId) return { stage: 'Planned' }
  let best: { stage: Stage; since?: string } = { stage: 'Planned' }
  const rank: Record<Stage, number> = { Planned: 0, Failed: 1, Sown: 2, Sprouted: 3 }
  for (const tray of trays) {
    for (const cell of tray.cells) {
      if (cell.seed !== seedId) continue
      const stage: Stage = cell.state === 'up' ? 'Sprouted' : cell.state === 'sown' ? 'Sown' : 'Failed'
      if (rank[stage] > rank[best.stage]) best = { stage, since: tray.sown }
    }
  }
  return best
}

/** The newest journal entry about a plant or its seed. */
export function lastNote(
  plant: Pick<Plant, 'id' | 'seed'> | undefined,
  seedId: string | undefined,
  journal: readonly JournalEntry[],
): JournalEntry | undefined {
  return journal
    .filter(e => (plant && e.plant === plant.id) || (seedId && e.seed === seedId))
    .sort((a, b) => b.date.localeCompare(a.date))[0]
}

/** "2026-05-10" → "May 10". */
export function shortDate(iso: string): string {
  const [, m, d] = iso.split('-').map(Number)
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return m && d ? `${months[m - 1] ?? ""} ${d}` : iso
}

/** The seed a plant comes from: its own seed id, or the best name match in the library. */
export function seedForPlant(plant: Pick<Plant, 'seed' | 'name' | 'variety'>, seeds: readonly Seed[]): Seed | undefined {
  if (plant.seed) {
    const own = seeds.find(s => s.id === plant.seed)
    if (own) return own
  }
  const exact = seeds.find(s => normalize(s.name) === normalize(plant.name) && normalize(s.variety) === normalize(plant.variety))
  return exact ?? seedsInText(`${plant.name} ${plant.variety}`, seeds)[0]
}
