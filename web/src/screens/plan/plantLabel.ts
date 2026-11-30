import type { Plant } from '../../data/types'

export const plantLabel = (p: Plant): string => (p.variety.trim() === '' ? p.name : `${p.name} ${p.variety}`)
