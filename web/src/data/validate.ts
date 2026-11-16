import { SEASONS, type Plant, type Planting, type Slot } from './types'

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
      if (slotIsEmpty(bed[season])) found.push(`${bed.id} ${season}: give a crop or mark it resting`)
    }
  }
  for (const id of bedIds) {
    if (!planned.has(id)) found.push(`No season plan for ${id}`)
  }
  return found
}
