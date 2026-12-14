// Sun Lab: whole-yard sun maps computed on the GPU, with what-if obstacles.
import type { Bed } from '../../../src/data/types'
import { RAMP_STEPS, ramp } from '../../../src/sun/ramp'
import { dailyHours, leafT, makeModel, type ObstacleKind, type ShadowModel } from '../../../src/sun/shadow'
import { bedStats, enToUV, uvToEN } from '../../../src/sun/lab/beds'
import { DLI_STEPS } from '../../../src/sun/lab/clearsky'
import { buildField, type AddedObstacle, type Field } from '../../../src/sun/lab/field'
import { createSunGpu } from '../../../src/sun/lab/gpu'
import { fetchMonth } from '../../../src/sun/lab/openmeteo'
import {
  clearSkySamples,
  dayOfYear,
  daysInMonth,
  hoursSamples,
  instantSamples,
  monthDays,
  weatherSamples,
  type SampleSet,
  type WeatherHour,
} from '../../../src/sun/lab/samples'

type Mode = 'now' | 'day' | 'month' | 'clear' | 'weather'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const getJSON = async <T>(url: string): Promise<T> => {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${url}: ${r.status}`)
  return (await r.json()) as T
}

const [dsm, beds, results] = await Promise.all([
  getJSON<unknown>('/dsm.json'),
  getJSON<Bed[]>('/beds.json'),
  getJSON<Record<string, { monthly: number[] }>>('/bed_results.json'),
])
const model: ShadowModel = makeModel(dsm)
const site = { lat: model.lat, lon: model.lon }
const gpu = createSunGpu(0.5)

const state = {
  mode: 'now' as Mode,
  year: 2026,
  weatherYear: 2025,
  month: 6,
  day: 21,
  minutes: 13 * 60,
  playing: false,
  tool: 'none' as 'none' | 'tree' | 'evergreen' | 'trellis' | 'shed',
  added: [] as AddedObstacle[],
  nextId: 1,
}

let field: Field = buildField(model)
let grid: Float32Array | null = null
let skyView: Float32Array | null = null
let current: SampleSet | null = null
let runToken = 0
const weatherCache = new Map<string, WeatherHour[]>()

// ---------- view: u/v frame like the app's bed map (u right, v up) ----------
const canvas = $<HTMLCanvasElement>('map')
const ctx = canvas.getContext('2d')!
const heat = document.createElement('canvas')
heat.width = model.W
heat.height = model.H
const heatCtx = heat.getContext('2d')!
const view = { s: 22, cu: -4, cv: -12 } // pixels per metre, centre in u/v

function resize() {
  const r = canvas.getBoundingClientRect()
  canvas.width = Math.round(r.width * devicePixelRatio)
  canvas.height = Math.round(r.height * devicePixelRatio)
  draw()
}
const toScreen = (u: number, v: number): [number, number] => [
  canvas.width / 2 + (u - view.cu) * view.s * devicePixelRatio,
  canvas.height / 2 - (v - view.cv) * view.s * devicePixelRatio,
]
const fromScreen = (x: number, y: number): [number, number] => [
  view.cu + (x * devicePixelRatio - canvas.width / 2) / (view.s * devicePixelRatio),
  view.cv - (y * devicePixelRatio - canvas.height / 2) / (view.s * devicePixelRatio),
]

// ---------- colour ----------
const hex = (h: string): [number, number, number] => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) as [number, number, number]
const STEP_FILLS = RAMP_STEPS.map(s => hex(ramp(s.min).fill))
const SHADE = hex('#3A4663')
const SUN = hex('#F5B731')
const OBST: Record<number, [number, number, number]> = { 0: [70, 74, 68], 0.6: [150, 190, 205], [-1]: [64, 96, 60] }

function stepIndex(x: number, steps: { min: number }[]) {
  let k = 0
  for (let i = 0; i < steps.length; i++) if (x >= steps[i].min) k = i
  return k
}

const isLight = () => state.mode === 'clear' || state.mode === 'weather'

/** Per-cell value shown on the map: hours/day, mol/m²/day, or the sunlit fraction now. */
function valueAt(c: number): number {
  if (!grid || !current) return NaN
  if (state.mode === 'now') return grid[c]
  const direct = grid[c] / current.days
  if (!isLight()) return direct
  return direct + (current.diffuse / current.days) * (skyView ? skyView[c] : 1)
}

function paintHeat() {
  const img = heatCtx.createImageData(model.W, model.H)
  const steps = isLight() ? DLI_STEPS : RAMP_STEPS
  for (let c = 0; c < model.W * model.H; c++) {
    let rgb: [number, number, number]
    const x = valueAt(c)
    if (Number.isNaN(x)) rgb = [128, 128, 128]
    else if (state.mode === 'now') rgb = SHADE.map((s, i) => s + (SUN[i] - s) * x) as [number, number, number]
    else rgb = STEP_FILLS[stepIndex(x, steps)]
    const top = field.data[c * 4]
    if (top > 0.3) {
      const o = OBST[field.data[c * 4 + 2]] ?? OBST[0]
      const a = Math.min(0.85, 0.45 + top / 30)
      rgb = rgb.map((v, i) => v + (o[i] - v) * a) as [number, number, number]
    }
    img.data.set([rgb[0], rgb[1], rgb[2], 255], c * 4)
  }
  heatCtx.putImageData(img, 0, 0)
}

function draw() {
  const dpr = devicePixelRatio
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = getComputedStyle(document.body).getPropertyValue('--bg')
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  // Heat image: pixel (j, i) has its corner at E = E0 + j·res, N = N1 − i·res.
  const s = view.s * dpr
  const k = s * model.res
  const [ue, un] = [Math.sin((133 * Math.PI) / 180), Math.cos((133 * Math.PI) / 180)]
  const [ve, vn] = [Math.sin((43 * Math.PI) / 180), Math.cos((43 * Math.PI) / 180)]
  const u0 = model.E0 * ue + model.N1 * un
  const v0 = model.E0 * ve + model.N1 * vn
  ctx.setTransform(k * ue, -k * ve, -k * un, k * vn, canvas.width / 2 + (u0 - view.cu) * s, canvas.height / 2 - (v0 - view.cv) * s)
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(heat, 0, 0)
  ctx.setTransform(1, 0, 0, 1, 0, 0)

  // Beds
  const stats = grid && current ? bedStats(beds, model, Float32Array.from({ length: model.W * model.H }, (_, c) => valueAt(c))) : null
  ctx.font = `${12 * dpr}px -apple-system, system-ui, sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (const b of beds) {
    const [x, y] = toScreen(b.u, b.v)
    ctx.lineWidth = 1.5 * dpr
    ctx.strokeStyle = 'rgba(20,20,20,0.85)'
    ctx.beginPath()
    if (b.d !== undefined) ctx.arc(x, y, (b.d / 2) * s, 0, Math.PI * 2)
    else ctx.rect(x - ((b.L ?? 0) / 2) * s, y - ((b.W ?? 0) / 2) * s, (b.L ?? 0) * s, (b.W ?? 0) * s)
    ctx.stroke()
    const val = stats?.[b.id]?.mean
    ctx.fillStyle = 'rgba(20,20,20,0.9)'
    ctx.fillText(val === undefined ? b.id : `${b.id} ${fmt(val)}`, x, y)
  }

  // Added obstacles
  for (const o of state.added) {
    const [u, v] = enToUV(o.E, o.N)
    const [x, y] = toScreen(u, v)
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 2 * dpr
    ctx.beginPath()
    if (o.shape === 'round') ctx.arc(x, y, o.r * s, 0, Math.PI * 2)
    else {
      const b = ((o.bearing ?? 0) * Math.PI) / 180
      const [du, dv] = enToUV(Math.sin(b) * o.r, Math.cos(b) * o.r)
      ctx.moveTo(x - du * s, y + dv * s)
      ctx.lineTo(x + du * s, y - dv * s)
    }
    ctx.stroke()
    ctx.fillStyle = '#fff'
    ctx.beginPath()
    ctx.arc(x, y, 4 * dpr, 0, Math.PI * 2)
    ctx.fill()
  }

  // North arrow: north is 43° anticlockwise of page-up.
  const nx = canvas.width - 36 * dpr
  const ny = 40 * dpr
  ctx.save()
  ctx.translate(nx, ny)
  ctx.rotate((-43 * Math.PI) / 180)
  ctx.fillStyle = getComputedStyle(document.body).getPropertyValue('--ink')
  ctx.beginPath()
  ctx.moveTo(0, -16 * dpr)
  ctx.lineTo(7 * dpr, 12 * dpr)
  ctx.lineTo(0, 6 * dpr)
  ctx.lineTo(-7 * dpr, 12 * dpr)
  ctx.fill()
  ctx.restore()

  renderBedTable(stats)
}

const fmt = (x: number) => (state.mode === 'now' ? `${Math.round(x * 100)}%` : x.toFixed(1))

function renderBedTable(stats: ReturnType<typeof bedStats> | null) {
  $('val-head').textContent = { now: 'Sun now', day: 'h/day', month: 'h/day', clear: 'mol/m²/d', weather: 'mol/m²/d' }[state.mode]
  const mi = state.month - 3
  $('bed-rows').innerHTML = beds
    .map(b => {
      const app = mi >= 0 && mi < 8 ? results[b.id]?.monthly[mi] : undefined
      const v = stats?.[b.id]
      return `<tr><td>${b.id}</td><td>${v ? fmt(v.mean) : '–'}</td><td>${app !== undefined ? app.toFixed(1) : '–'}</td></tr>`
    })
    .join('')
}

function renderLegend() {
  const ul = $('legend')
  if (state.mode === 'now') {
    ul.innerHTML = `<li><span style="background:#F5B731"></span>In sun</li><li><span style="background:#3A4663"></span>In shade</li>`
    return
  }
  const steps = isLight() ? DLI_STEPS : RAMP_STEPS
  const unit = isLight() ? 'mol/m² a day' : 'hours of direct sun a day'
  ul.innerHTML =
    `<li class="muted small">${unit}</li>` +
    [...steps]
      .reverse()
      .map(st => `<li><span style="background:${ramp(RAMP_STEPS[stepIndex(st.min, steps)].min).fill}"></span>${st.label}</li>`)
      .join('')
}

// ---------- compute ----------
async function samplesFor(): Promise<SampleSet> {
  const { year, month, day } = state
  switch (state.mode) {
    case 'now':
      return instantSamples(site, year, month, day, state.minutes / 60)
    case 'day':
      return hoursSamples(site, [[year, month, day]], 15)
    case 'month':
      return hoursSamples(site, monthDays(year, month, 3), 15)
    case 'clear':
      return clearSkySamples(site, monthDays(year, month, 3), 15)
    case 'weather': {
      const key = `${state.weatherYear}-${month}`
      if (!weatherCache.has(key)) {
        status('Fetching weather from Open-Meteo…')
        weatherCache.set(key, await fetchMonth(site.lat, site.lon, state.weatherYear, month))
      }
      return weatherSamples(site, weatherCache.get(key)!, 10)
    }
  }
}

function status(text: string) {
  $('status').textContent = text
}

async function recompute() {
  const token = ++runToken
  let set: SampleSet
  try {
    set = await samplesFor()
  } catch (e) {
    status(`Could not get samples: ${(e as Error).message}`)
    return
  }
  if (token !== runToken) return
  const t0 = performance.now()
  gpu.setField(field)
  gpu.start(set.samples)
  if (isLight()) {
    const doy = dayOfYear(state.year, state.month, 15)
    skyView = gpu.skyView(leafT(doy))
  }
  const tick = () => {
    if (token !== runToken) return
    const done = gpu.step(2)
    if (!done) {
      status(`Computing… ${Math.round(gpu.progress() * 100)}% of ${set.samples.length} sun positions`)
      requestAnimationFrame(tick)
      return
    }
    grid = gpu.read()
    current = set
    const ms = performance.now() - t0
    const cells = model.W * model.H
    status(
      state.mode === 'now'
        ? `${String(Math.floor(state.minutes / 60)).padStart(2, '0')}:${String(state.minutes % 60).padStart(2, '0')} · ${ms.toFixed(0)} ms`
        : `${set.samples.length} sun positions × ${cells.toLocaleString()} cells in ${ms.toFixed(0)} ms` +
            (isLight() ? ` · diffuse ${(set.diffuse / set.days).toFixed(1)} mol/m²/d on open ground` : ''),
    )
    paintHeat()
    draw()
  }
  tick()
}

function rebuildField() {
  field = buildField(model, state.added)
  void recompute()
}

// ---------- controls ----------
const monthSel = $<HTMLSelectElement>('month')
monthSel.innerHTML = Array.from({ length: 12 }, (_, i) => {
  const name = new Date(2026, i, 1).toLocaleString('en', { month: 'long' })
  return `<option value="${i + 1}">${name}</option>`
}).join('')
monthSel.value = String(state.month)
monthSel.onchange = () => {
  state.month = +monthSel.value
  state.day = Math.min(state.day, daysInMonth(state.year, state.month))
  $<HTMLInputElement>('day').value = String(state.day)
  void recompute()
}
$<HTMLInputElement>('day').value = String(state.day)
$<HTMLInputElement>('day').onchange = e => {
  state.day = Math.max(1, Math.min(daysInMonth(state.year, state.month), +(e.target as HTMLInputElement).value || 1))
  void recompute()
}
$<HTMLInputElement>('year').onchange = e => {
  state.weatherYear = +(e.target as HTMLInputElement).value
  void recompute()
}
const timeIn = $<HTMLInputElement>('time')
const timeOut = $<HTMLOutputElement>('time-out')
const setTime = (m: number) => {
  state.minutes = m
  timeIn.value = String(m)
  timeOut.textContent = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}
timeIn.oninput = () => {
  setTime(+timeIn.value)
  void recompute()
}
$('play').onclick = () => {
  state.playing = !state.playing
  $('play').textContent = state.playing ? 'Pause' : 'Play'
  let last = performance.now()
  const loop = (now: number) => {
    if (!state.playing || state.mode !== 'now') return
    if (now - last > 40) {
      last = now
      setTime(state.minutes >= 1260 ? 300 : state.minutes + 5)
      void recompute()
    }
    requestAnimationFrame(loop)
  }
  requestAnimationFrame(loop)
}

for (const r of document.querySelectorAll<HTMLInputElement>('input[name=mode]')) {
  r.onchange = () => {
    state.mode = r.value as Mode
    $('time-wrap').hidden = state.mode !== 'now'
    $('day-wrap').hidden = !(state.mode === 'now' || state.mode === 'day')
    $('year-wrap').hidden = state.mode !== 'weather'
    $('weather-note').hidden = state.mode !== 'weather'
    renderLegend()
    void recompute()
  }
}
for (const r of document.querySelectorAll<HTMLInputElement>('input[name=tool]')) {
  r.onchange = () => {
    state.tool = r.value as typeof state.tool
    canvas.classList.toggle('placing', state.tool !== 'none')
  }
}

$('groups').innerHTML = Object.entries(model.groups)
  .map(([k, g]) => `<label><input type="checkbox" data-group="${k}" checked /> ${g.name} <span class="muted small">${g.top} m</span></label>`)
  .join('')
for (const cb of document.querySelectorAll<HTMLInputElement>('[data-group]')) {
  cb.onchange = () => {
    model.groups[cb.dataset.group!].on = cb.checked
    rebuildField()
  }
}

const PRESETS: Record<Exclude<typeof state.tool, 'none'>, Omit<AddedObstacle, 'id' | 'E' | 'N'> & { label: string }> = {
  tree: { label: 'Tree', kind: 'deciduous', r: 3, top: 8, base: 2, shape: 'round' },
  evergreen: { label: 'Evergreen', kind: 'evergreen', r: 1.5, top: 5, base: 0, shape: 'round' },
  trellis: { label: 'Trellis', kind: 'deciduous' as ObstacleKind, r: 1.5, top: 2, base: 0, shape: 'wall', bearing: 133 },
  shed: { label: 'Shed', kind: 'solid', r: 1.5, top: 2.5, base: 0, shape: 'round' },
}

function renderAdded() {
  $('added').innerHTML = state.added
    .map(
      o =>
        `<li data-id="${o.id}">#${o.id} <input type="range" min="1" max="20" step="0.5" value="${o.top}" aria-label="Height" /><span>${o.top} m</span><button type="button" aria-label="Remove">×</button></li>`,
    )
    .join('')
  for (const li of $('added').querySelectorAll('li')) {
    const o = state.added.find(a => a.id === +li.dataset.id!)!
    const range = li.querySelector('input')!
    range.oninput = () => {
      o.top = +range.value
      li.querySelector('span')!.textContent = `${o.top} m`
      rebuildField()
    }
    li.querySelector('button')!.onclick = () => {
      state.added = state.added.filter(a => a !== o)
      renderAdded()
      rebuildField()
    }
  }
}

// ---------- pointer: place, drag, pan, zoom, hover ----------
let drag: { kind: 'pan'; x: number; y: number } | { kind: 'move'; o: AddedObstacle } | null = null
canvas.onpointerdown = e => {
  canvas.setPointerCapture(e.pointerId)
  const [u, v] = fromScreen(e.offsetX, e.offsetY)
  const [E, N] = uvToEN(u, v)
  if (state.tool !== 'none') {
    const { label: _label, ...p } = PRESETS[state.tool]
    void _label
    const o: AddedObstacle = { ...p, id: state.nextId++, E, N }
    state.added.push(o)
    renderAdded()
    rebuildField()
    drag = { kind: 'move', o }
    return
  }
  const hit = state.added.find(o => Math.hypot(o.E - E, o.N - N) < Math.max(0.8, o.shape === 'round' ? o.r : 0.8))
  drag = hit ? { kind: 'move', o: hit } : { kind: 'pan', x: e.offsetX, y: e.offsetY }
}
canvas.onpointermove = e => {
  const [u, v] = fromScreen(e.offsetX, e.offsetY)
  const [E, N] = uvToEN(u, v)
  const i = Math.floor((model.N1 - N) / model.res)
  const j = Math.floor((E - model.E0) / model.res)
  if (grid && i >= 0 && j >= 0 && i < model.H && j < model.W) {
    const x = valueAt(i * model.W + j)
    const unit = { now: ' in sun', day: ' h/day', month: ' h/day', clear: ' mol/m²/day', weather: ' mol/m²/day' }[state.mode]
    const sv = isLight() && skyView ? ` · sky view ${Math.round(skyView[i * model.W + j] * 100)}%` : ''
    $('hover').textContent = `${fmt(x)}${unit}${sv} · u ${u.toFixed(1)} v ${v.toFixed(1)}`
  }
  if (!drag) return
  if (drag.kind === 'pan') {
    view.cu -= (e.offsetX - drag.x) / view.s
    view.cv += (e.offsetY - drag.y) / view.s
    drag.x = e.offsetX
    drag.y = e.offsetY
    draw()
  } else {
    drag.o.E = E
    drag.o.N = N
    rebuildField()
  }
}
canvas.onpointerup = () => {
  drag = null
}
canvas.onwheel = e => {
  e.preventDefault()
  const [u, v] = fromScreen(e.offsetX, e.offsetY)
  view.s = Math.max(3, Math.min(200, view.s * Math.exp(-e.deltaY * 0.002)))
  const [u2, v2] = fromScreen(e.offsetX, e.offsetY)
  view.cu += u - u2
  view.cv += v - v2
  draw()
}

// ---------- parity: GPU against the CPU model in ../shadow.ts ----------
$('parity').onclick = async () => {
  const out = $('parity-out')
  if (state.added.length) {
    out.textContent = 'Remove added obstacles first: the CPU model only knows the DSM.'
    return
  }
  out.textContent = 'Running…'
  const { year, month, day } = state
  const set = hoursSamples(site, [[year, month, day]], 15)
  gpu.setField(field)
  gpu.start(set.samples)
  while (!gpu.step(8));
  const g = gpu.read()
  const cells: number[] = []
  // 300 cells around the beds, the rest anywhere.
  for (let k = 0; k < 400; k++) {
    if (k < 300) {
      const [E, N] = uvToEN(-14 + Math.random() * 20, -17 + Math.random() * 9)
      cells.push(Math.floor((model.N1 - N) / model.res) * model.W + Math.floor((E - model.E0) / model.res))
    } else cells.push(Math.floor(Math.random() * model.W * model.H))
  }
  const pts = cells.map(c => [model.E0 + ((c % model.W) + 0.5) * model.res, model.N1 - (Math.floor(c / model.W) + 0.5) * model.res, 0.5] as [number, number, number])
  const t0 = performance.now()
  const cpu = dailyHours(model, pts, year, month, day, 15).hours
  const cpuMs = performance.now() - t0
  let worst = 0
  let off = 0
  cells.forEach((c, k) => {
    const d = Math.abs(cpu[k] - g[c])
    worst = Math.max(worst, d)
    if (d > 0.01) off++
  })
  out.textContent = `${cells.length} cells, ${month}/${day}: largest difference ${worst.toFixed(3)} h, ${off} cells off by more than 0.01 h. CPU took ${cpuMs.toFixed(0)} ms for these ${cells.length} cells; the GPU does all ${(model.W * model.H).toLocaleString()}.`
  ;(window as unknown as { parity: unknown }).parity = { worst, off, n: cells.length }
  void recompute()
}

// ---------- start ----------
new ResizeObserver(resize).observe(canvas)
setTime(state.minutes)
renderLegend()
void recompute()
