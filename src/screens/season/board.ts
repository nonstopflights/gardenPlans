import { SEASONS, type BedPlan, type Plant, type Planting, type Season, type SeasonCrop, type Seed, type Slot } from '../../data/types'
import { normalize, seedsInText } from '../../photos/photos'
import { seedLabel } from '../../sun/suggest'
import { plantLabel } from '../plan/plantLabel'

export interface Cell { bed: string; season: Season }
export interface Source extends Cell { index: number; entry: SeasonCrop }
export const cellName = ({ bed, season }: Cell) => `${bed} ${season}`
export const entryKey = (entry: SeasonCrop) =>
  entry.seed ? 'seed:' + entry.seed : entry.plant ? 'plant:' + entry.plant : 'text:' + normalize(entry.label)

export function inventory(seeds: Seed[], plants: Plant[]) {
  const items: SeasonCrop[] = seeds.filter(s => s.status !== 'past').map(s => ({ label: seedLabel(s), seed: s.id }))
  for (const p of plants) {
    const seed = seeds.find(s => s.id === p.seed) ?? seeds.find(s =>
      normalize(s.name) === normalize(p.name) && normalize(s.variety) === normalize(p.variety))
    if (seed && seed.status !== 'past') continue
    items.push({ label: plantLabel(p), plant: p.id })
  }
  return items.sort((a, b) => a.label.localeCompare(b.label))
}

// Only infer entries for older, free-text plans. Keep unnamed crops and directions intact.
function readCrop(text: string, seeds: Seed[]): SeasonCrop[] {
  const entries: SeasonCrop[] = []
  for (const part of text.split(';')) {
    const colon = part.indexOf(':')
    const group = part.slice(0, colon + 1).trim()
    for (const token of part.slice(colon + 1).split(/,\s*(?!\s*(?:then|caged|vines|kept)\b)/i)) {
      const label = token.trim()
      if (!label) continue
      const matches = seedsInText(label, seeds)
      const exact = seeds.find(s => normalize(seedLabel(s)) === normalize(label))
      const seed = exact ?? (matches.length === 1 ? matches[0] : undefined)
      entries.push(seed ? { label, seed: seed.id } : { label: group ? group + ' ' + label : label })
    }
  }
  return entries
}

export function entriesBySeason(bed: BedPlan, seeds: Seed[]) {
  const result = {} as Record<Season, SeasonCrop[]>
  let previous: SeasonCrop[] = []
  for (const season of SEASONS) {
    const slot = bed[season]
    if ('resting' in slot) previous = []
    else if (slot.entries) previous = slot.entries
    else if (!previous.length || !/\buntil\b|^perennial herbs/i.test(slot.crop) || seedsInText(slot.crop, seeds).length) {
      previous = readCrop(slot.crop, seeds)
    }
    result[season] = previous
  }
  return result
}

export type Board = Record<string, Record<Season, SeasonCrop[]>>
export function readBoard(plan: Planting, seeds: Seed[]): Board {
  return Object.fromEntries(plan.beds.map(bed => [bed.id, entriesBySeason(bed, seeds)]))
}

function writeSlot(slot: Slot, entries: SeasonCrop[]): Slot {
  const note = slot.note === undefined ? {} : { note: slot.note }
  return entries.length ? { crop: entries.map(e => e.label).join('; '), entries, ...note } : { resting: true, ...note }
}

function removeFromSlot(slot: Slot, existing: SeasonCrop[], index: number): Slot {
  const remaining = existing.filter((_, j) => j !== index)
  const next = writeSlot(slot, remaining)
  // Removing an appended crop restores the exact written plan, including group names and directions.
  if ('crop' in next && 'crop' in slot && index === existing.length - 1) {
    const suffix = '; ' + existing[index].label
    if (slot.crop.endsWith(suffix)) next.crop = slot.crop.slice(0, -suffix.length)
  }
  return next
}

function addToSlot(slot: Slot, existing: SeasonCrop[], entry: SeasonCrop): Slot {
  const added = writeSlot(slot, [...existing, entry])
  if ('crop' in added && 'crop' in slot && slot.crop.trim()) added.crop = slot.crop + '; ' + entry.label
  return added
}

/** All changes to the source and destination belong to the same autosave and undo step. */
export function changeBoard(plan: Planting, board: Board, entry: SeasonCrop, from?: Source, to?: Cell): Planting {
  const destination = to && board[to.bed]?.[to.season]
  if (to && (!destination || destination.some(e => entryKey(e) === entryKey(entry)))) return plan
  if (from && board[from.bed]?.[from.season][from.index] !== from.entry) return plan
  return { ...plan, beds: plan.beds.map(bed => {
    if (bed.id !== from?.bed && bed.id !== to?.bed) return bed
    const next = { ...bed }
    const row = board[bed.id]
    for (const [i, season] of SEASONS.entries()) {
      const slot = bed[season]
      if (from?.bed === bed.id && from.season === season) {
        next[season] = removeFromSlot(slot, row[season], from.index)
      } else if (to?.bed === bed.id && to.season === season) {
        next[season] = addToSlot(slot, row[season], entry)
      } else if (i && 'crop' in slot && row[season] === row[SEASONS[i-1]] && next[SEASONS[i-1]] !== bed[SEASONS[i-1]]) {
        // An edit to summer must not silently change "until frost" in fall.
        next[season] = { ...slot, entries: row[season] }
      }
    }
    return next
  }) }
}

/** Assign to all three seasons without disturbing other entries or repeating a variety. */
export function allSeason(plan: Planting, board: Board, bed: string, entry: SeasonCrop): Planting {
  const row = board[bed]
  if (!row) return plan
  const missing = SEASONS.filter(s => !row[s].some(e => entryKey(e) === entryKey(entry)))
  if (!missing.length) return plan
  return { ...plan, beds: plan.beds.map(b => {
    if (b.id !== bed) return b
    const next = { ...b }
    for (const season of missing) next[season] = addToSlot(b[season], row[season], entry)
    return next
  }) }
}
