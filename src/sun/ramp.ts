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

/** Continuous amber scale for the month scrubber: pale at no sun, deep orange at 10.5 h. */
const SCALE: [number, [number, number, number]][] = [
  [0, [244, 244, 245]],
  [3, [254, 243, 199]],
  [6, [252, 211, 77]],
  [8.5, [245, 158, 11]],
  [10.5, [194, 65, 12]],
]

export function sunScale(hours: number): { fill: string; ink: RampInk } {
  const ink: RampInk = hours >= 9.4 ? '#FFFFFF' : '#1C1C1E'
  if (hours <= 0) return { fill: 'rgb(244, 244, 245)', ink }
  for (let i = 1; i < SCALE.length; i++) {
    const [h1, c1] = SCALE[i]
    const [h0, c0] = SCALE[i - 1]
    if (hours <= h1) {
      const t = (hours - h0) / (h1 - h0)
      const [r, g, b] = c0.map((v, k) => Math.round(v + (c1[k] - v) * t))
      return { fill: `rgb(${r}, ${g}, ${b})`, ink }
    }
  }
  return { fill: 'rgb(194, 65, 12)', ink }
}
