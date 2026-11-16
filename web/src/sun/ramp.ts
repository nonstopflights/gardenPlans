export type RampInk = '#1C1C1E' | '#FFFFFF'

/** The sun ramp shared by the map, heat grid and inspector: fill for the hours, and the text colour on it. */
export function ramp(hours: number): { fill: string; ink: RampInk } {
  if (hours >= 8.5) return { fill: '#F59A0B', ink: '#1C1C1E' }
  if (hours >= 6.5) return { fill: '#F2C54A', ink: '#1C1C1E' }
  if (hours >= 4.5) return { fill: '#DCCB8E', ink: '#1C1C1E' }
  if (hours >= 2.5) return { fill: '#64718C', ink: '#FFFFFF' }
  return { fill: '#3A4663', ink: '#FFFFFF' }
}

/** The ramp's steps, darkest first, for legends. */
export const RAMP_STEPS: { min: number; label: string }[] = [
  { min: 0, label: 'under 2.5 h' },
  { min: 2.5, label: '2.5–4.5 h' },
  { min: 4.5, label: '4.5–6.5 h' },
  { min: 6.5, label: '6.5–8.5 h' },
  { min: 8.5, label: '8.5 h or more' },
]
