// Garden sun engine: solar position and local time. Ported from site/sun.js.

export const RAD = Math.PI / 180
export const DEG = 180 / Math.PI

/** Altitude of the sun's centre when its upper limb touches the horizon. */
export const LIMB_ALTITUDE = -0.2666

export interface SolarPosition {
  /** Apparent altitude in degrees, refraction included. */
  alt: number
  /** Azimuth in degrees clockwise from north. */
  az: number
  /** Declination in degrees. */
  decl: number
  /** Equation of time in minutes. */
  eqt: number
}

// NOAA solar position (General Solar Position Calculations, NOAA GML) — accurate to ~0.01° here.
export function solarPosition(utcMs: number, lat: number, lon: number): SolarPosition {
  const jd = utcMs / 86400000 + 2440587.5
  const T = (jd - 2451545) / 36525
  const L0 = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T)
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T)
  const C =
    Math.sin(M * RAD) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    Math.sin(2 * M * RAD) * (0.019993 - 0.000101 * T) +
    Math.sin(3 * M * RAD) * 0.000289
  const trueLong = L0 + C
  const omega = 125.04 - 1934.136 * T
  const lambda = trueLong - 0.00569 - 0.00478 * Math.sin(omega * RAD)
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60
  const eps = eps0 + 0.00256 * Math.cos(omega * RAD)
  const decl = Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD))
  const y = Math.tan((eps * RAD) / 2) ** 2
  const eqt =
    4 *
    DEG *
    (y * Math.sin(2 * L0 * RAD) -
      2 * e * Math.sin(M * RAD) +
      4 * e * y * Math.sin(M * RAD) * Math.cos(2 * L0 * RAD) -
      0.5 * y * y * Math.sin(4 * L0 * RAD) -
      1.25 * e * e * Math.sin(2 * M * RAD))
  const minutesUTC = (((utcMs / 60000) % 1440) + 1440) % 1440
  let tst = (minutesUTC + eqt + 4 * lon) % 1440
  if (tst < 0) tst += 1440
  let ha = tst / 4 - 180
  if (ha < -180) ha += 360
  const cz = Math.sin(lat * RAD) * Math.sin(decl) + Math.cos(lat * RAD) * Math.cos(decl) * Math.cos(ha * RAD)
  const zen = Math.acos(Math.max(-1, Math.min(1, cz)))
  let alt = 90 - zen * DEG
  // atmospheric refraction (NOAA)
  const te = Math.tan(alt * RAD)
  let r = 0
  if (alt > 85) r = 0
  else if (alt > 5) r = 58.1 / te - 0.07 / te ** 3 + 0.000086 / te ** 5
  else if (alt > -0.575) r = 1735 + alt * (-518.2 + alt * (103.4 + alt * (-12.79 + alt * 0.711)))
  else r = -20.772 / te
  alt += r / 3600
  let az =
    Math.acos(
      Math.max(-1, Math.min(1, (Math.sin(lat * RAD) * Math.cos(zen) - Math.sin(decl)) / (Math.cos(lat * RAD) * Math.sin(zen)))),
    ) * DEG
  az = ha > 0 ? (az + 180) % 360 : (540 - az) % 360
  return { alt, az, decl: decl * DEG, eqt }
}

/** US Eastern offset for a local date (m 1-12): DST from the 2nd Sunday of March to the 1st Sunday of November. */
export function easternOffsetHours(y: number, m: number, d: number): -4 | -5 {
  const nthSunday = (mo: number, n: number): number => {
    const f = new Date(Date.UTC(y, mo - 1, 1)).getUTCDay()
    return 1 + ((7 - f) % 7) + 7 * (n - 1)
  }
  const start = nthSunday(3, 2)
  const end = nthSunday(11, 1)
  const md = m * 100 + d
  const s = 300 + start
  const e = 1100 + end
  return md >= s && md < e ? -4 : -5 // change happens at 2 am, so daytime follows the new offset
}

export function localToUtcMs(y: number, m: number, d: number, hours: number): number {
  const off = easternOffsetHours(y, m, d)
  return Date.UTC(y, m - 1, d) + (hours - off) * 3600000
}

/**
 * Sunrise, solar noon and sunset in local clock hours. Same method as SunEngine.day in
 * the Swift port: golden-section search for the highest altitude, then bisection for
 * the moments the upper limb meets the horizon.
 */
export function dayTimes(
  y: number,
  m: number,
  d: number,
  lat: number,
  lon: number,
): { sunrise: number; noon: number; sunset: number } {
  const alt = (h: number): number => solarPosition(localToUtcMs(y, m, d, h), lat, lon).alt
  let lo = 9
  let hi = 16
  for (let i = 0; i < 80; i++) {
    const a = lo + (hi - lo) * 0.382
    const b = lo + (hi - lo) * 0.618
    if (alt(a) > alt(b)) hi = b
    else lo = a
  }
  const noon = (lo + hi) / 2
  const crossing = (from: number, to: number): number => {
    let l = from
    let h = to
    const rising = alt(l) - LIMB_ALTITUDE < 0
    for (let i = 0; i < 60; i++) {
      const mid = (l + h) / 2
      if (alt(mid) - LIMB_ALTITUDE < 0 === rising) l = mid
      else h = mid
    }
    return (l + h) / 2
  }
  return { sunrise: crossing(3, noon), noon, sunset: crossing(noon, 22) }
}
