// Dumps reference values from site/sun.js so other ports (the Swift SunEngine) can be
// checked against it. Usage: node scripts/sun/fixture.js > app/Tests/GardenKitTests/Fixtures/sun.json
const S = require('../../site/sun.js');
const lat = 39.93198, lon = -76.28046;

// Sunrise/sunset: refracted centre altitude crosses -0.2666° (upper limb on the horizon).
const LIMB = -0.2666;
function crossing(y, m, d, lo, hi) {
  const alt = h => S.solarPosition(S.localToUtcMs(y, m, d, h), lat, lon).alt - LIMB;
  const rising = alt(lo) < 0;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if ((alt(mid) < 0) === rising) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}
function solarNoon(y, m, d) {
  let lo = 9, hi = 16; // golden-section on altitude
  const f = h => -S.solarPosition(S.localToUtcMs(y, m, d, h), lat, lon).alt;
  for (let i = 0; i < 80; i++) {
    const a = lo + (hi - lo) * 0.382, b = lo + (hi - lo) * 0.618;
    if (f(a) < f(b)) hi = b; else lo = a;
  }
  return (lo + hi) / 2;
}

const times = [];
const named = [[2026, 6, 21], [2026, 12, 21], [2026, 3, 20], [2026, 9, 22]];
for (const [y, m, d] of named) for (let h = 5; h <= 20; h += 0.5) times.push([y, m, d, h]);
times.push([2026, 6, 21, 14.0], [2027, 4, 28, 9.25], [2025, 10, 11, 16.75], [2028, 2, 29, 12.1]);

const positions = times.map(([y, m, d, h]) => {
  const utcMs = S.localToUtcMs(y, m, d, h);
  const p = S.solarPosition(utcMs, lat, lon);
  return { y, m, d, h, utcMs, alt: p.alt, az: p.az, decl: p.decl, eqt: p.eqt };
});

const offsets = [];
for (const y of [2025, 2026, 2027, 2028])
  for (const [m, d] of [[1, 1], [3, 7], [3, 8], [3, 9], [3, 14], [3, 15], [6, 21], [10, 31], [11, 1], [11, 2], [11, 7], [11, 8], [12, 31]])
    offsets.push({ y, m, d, offset: S.easternOffsetHours(y, m, d) });

const days = [];
for (const [y, m, d] of [...named, [2026, 4, 28], [2026, 10, 11], [2026, 1, 15]])
  days.push({ y, m, d, sunrise: crossing(y, m, d, 3, solarNoon(y, m, d)), noon: solarNoon(y, m, d),
              sunset: crossing(y, m, d, solarNoon(y, m, d), 22) });

const leaf = [1, 104, 105, 120, 135, 200, 288, 300, 334, 335, 365].map(doy => ({ doy, t: S.leafT(doy) }));

console.log(JSON.stringify({ lat, lon, limb: LIMB, positions, offsets, days, leaf }));
