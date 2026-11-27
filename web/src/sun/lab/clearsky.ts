// Clear-sky irradiance (ASHRAE 1985 model) and the conversion to plant light.
// DNI = A·exp(−B / sin(alt)), DHI = C·DNI, with monthly A, B, C.
// Good to about 10% on clear days in the mid-latitudes; real skies come from Open-Meteo.
import { RAD } from '../solar'

const ABC: [number, number, number][] = [
  [1230, 0.142, 0.058],
  [1215, 0.144, 0.06],
  [1186, 0.156, 0.071],
  [1136, 0.18, 0.097],
  [1104, 0.196, 0.121],
  [1088, 0.205, 0.134],
  [1085, 0.207, 0.136],
  [1107, 0.201, 0.122],
  [1151, 0.177, 0.092],
  [1192, 0.16, 0.073],
  [1221, 0.149, 0.063],
  [1233, 0.142, 0.057],
]

/** Shortwave watts to PAR photons: ~45% of sunlight is PAR, at ~4.57 µmol per joule. */
export const PAR_MOL_PER_J = 0.45 * 4.57e-6

/** Clear-sky direct normal and diffuse horizontal irradiance (W/m²) for a sun altitude in degrees and month 1-12. */
export function clearSky(alt: number, month: number): { dni: number; dhi: number } {
  if (alt <= 0) return { dni: 0, dhi: 0 }
  const [A, B, C] = ABC[month - 1]
  const dni = A * Math.exp(-B / Math.sin(alt * RAD))
  return { dni, dhi: C * dni }
}

/** Daily light integral steps (mol/m²/day), darkest first, matched to what crops need. */
export const DLI_STEPS: { min: number; label: string }[] = [
  { min: 0, label: 'under 6 · shade plants' },
  { min: 6, label: '6–12 · lettuce, herbs' },
  { min: 12, label: '12–17 · greens, roots' },
  { min: 17, label: '17–22 · beans, squash' },
  { min: 22, label: '22 or more · tomatoes, peppers' },
]
