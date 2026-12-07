import { CELL_STATES, SEASONS, type Plant, type Planting, type Seed, type Slot, type Tray } from './types'

// Ported from GardenValidator (app/Sources/GardenKit/GardenRepository.swift). Messages and
// their order must match: plants in order, then the plan's beds, then beds with no plan.

/** True for undefined, empty or whitespace-only text. */
export function isBlank(s: string | undefined): boolean {
  return s === undefined || s.trim() === ''
}

const ID_PATTERN = /^[a-z0-9-]+$/

function label(plant: Plant): string {
  return plant.variety === '' ? plant.name : `${plant.name} ${plant.variety}`
}

export function validatePlants(plants: Plant[], bedIds: string[]): string[] {
  const found: string[] = []
  const beds = new Set(bedIds)
  const seen = new Set<string>()
  for (const plant of plants) {
    if (!ID_PATTERN.test(plant.id)) {
      found.push(`Plant id "${plant.id}" must be lower-case letters, digits and dashes`)
    }
    if (seen.has(plant.id)) found.push(`Two plants share the id ${plant.id}`)
    seen.add(plant.id)
    if (isBlank(plant.name)) found.push(`A plant (${plant.id}) has no name`)
    if (plant.tray !== null && plant.tray !== undefined && plant.tray < 1) {
      found.push(`${label(plant)}: tray must be 1 or more`)
    }
    if (!beds.has(plant.bed)) found.push(`${label(plant)} is in unknown bed ${plant.bed}`)
  }
  return found
}

function slotIsEmpty(slot: Slot | undefined): boolean {
  if (!slot) return true
  if ('resting' in slot && slot.resting === true) return false
  return isBlank('crop' in slot ? slot.crop : undefined)
}

export function validatePlanting(plan: Planting, bedIds: string[]): string[] {
  const found: string[] = []
  const beds = new Set(bedIds)
  const planned = new Set<string>()
  for (const bed of plan.beds) {
    if (!beds.has(bed.id)) found.push(`The season plan has unknown bed ${bed.id}`)
    if (planned.has(bed.id)) found.push(`The season plan lists ${bed.id} twice`)
    planned.add(bed.id)
    for (const season of SEASONS) {
      if (slotIsEmpty(bed[season])) found.push(`${bed.id} ${season}: give a crop or mark it empty this season`)
    }
  }
  for (const id of bedIds) {
    if (!planned.has(id)) found.push(`No season plan for ${id}`)
  }
  return found
}

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

/** True for a real calendar date written YYYY-MM-DD. */
export function isDate(s: string): boolean {
  const m = DATE_PATTERN.exec(s)
  if (!m) return false
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3])
}

export const MAX_TRAY_SIDE = 24

/** Web-only for now (contract 1.4.0); seedIds empty skips the seed check, as before contract 1.3.0. */
export function validateTrays(trays: Tray[], seedIds: string[]): string[] {
  const found: string[] = []
  const seeds = new Set(seedIds)
  const seen = new Set<string>()
  for (const tray of trays) {
    const name = isBlank(tray.name) ? tray.id : tray.name
    if (!ID_PATTERN.test(tray.id)) found.push(`Tray id "${tray.id}" must be lower-case letters, digits and dashes`)
    if (seen.has(tray.id)) found.push(`Two trays share the id ${tray.id}`)
    seen.add(tray.id)
    if (isBlank(tray.name)) found.push(`A tray (${tray.id}) has no name`)
    if (!isDate(tray.sown)) found.push(`${name}: sown date must be a real date, YYYY-MM-DD`)
    const sizeOk = (n: number) => Number.isInteger(n) && n >= 1 && n <= MAX_TRAY_SIDE
    if (!sizeOk(tray.rows) || !sizeOk(tray.cols)) {
      found.push(`${name}: rows and columns must be whole numbers from 1 to ${MAX_TRAY_SIDE}`)
      continue
    }
    const size = tray.rows * tray.cols
    const cells = new Set<number>()
    for (const c of tray.cells) {
      if (!Number.isInteger(c.cell) || c.cell < 0 || c.cell >= size) {
        found.push(`${name}: cell ${c.cell} is outside the ${tray.rows} × ${tray.cols} tray`)
      } else if (cells.has(c.cell)) {
        found.push(`${name}: cell ${c.cell} is listed twice`)
      }
      cells.add(c.cell)
      if (seeds.size > 0 && !seeds.has(c.seed)) found.push(`${name}: cell ${c.cell} has unknown seed ${c.seed}`)
      if (!CELL_STATES.includes(c.state)) found.push(`${name}: cell ${c.cell} has unknown state ${c.state}`)
    }
  }
  return found
}

const SEED_STATUSES: readonly Seed['status'][] = ['current', 'want', 'past']
const HEIGHTS = ['tall', 'medium', 'short']

/** The seed library (contract 1.3.0); what db/002 save_seeds needs to store a row. */
export function validateSeeds(seeds: Seed[]): string[] {
  const found: string[] = []
  const seen = new Set<string>()
  for (const seed of seeds) {
    const name = isBlank(seed.variety) ? seed.name : `${seed.name} ${seed.variety}`
    if (!ID_PATTERN.test(seed.id)) found.push(`Seed id "${seed.id}" must be lower-case letters, digits and dashes`)
    if (seen.has(seed.id)) found.push(`Two seeds share the id ${seed.id}`)
    seen.add(seed.id)
    if (isBlank(seed.name)) found.push(`A seed (${seed.id}) has no name`)
    if (!SEED_STATUSES.includes(seed.status)) found.push(`${name}: status must be current, want or past`)
    if (seed.height !== undefined && !HEIGHTS.includes(seed.height)) found.push(`${name}: height must be tall, medium or short`)
  }
  return found
}
