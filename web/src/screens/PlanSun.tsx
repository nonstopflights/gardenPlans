import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useGarden } from '../store/useGarden'
import { groundSteps, weatherYearFor, type Light } from '../sun/ground'
import { bedStats } from '../sun/lab/beds'
import { RAMP_STEPS, ramp } from '../sun/ramp'
import { BedMap } from './plan/BedMap'
import { HeatGrid } from './plan/HeatGrid'
import { Inspector } from './plan/Inspector'
import { MONTHS, defaultMonth, monthName, parseMonth } from './plan/month'
import { useGround } from './plan/useGround'

const LIGHTS: { id: Light; label: string }[] = [
  { id: 'hours', label: 'Sun hours' },
  { id: 'clear', label: 'Clear-sky light' },
  { id: 'weather', label: 'Real weather' },
]

const parseLight = (s: string | null): Light => (s === 'clear' || s === 'weather' ? s : 'hours')

/** Plan and sun, the home screen. URL state: ?bed=A4&month=7&light=clear. */
export function PlanSun() {
  const data = useGarden(s => s.static)
  const planting = useGarden(s => s.planting)
  const plants = useGarden(s => s.plants)
  const [params, setParams] = useSearchParams()
  const [showGround, setShowGround] = useState(true)
  const month = parseMonth(params.get('month'), defaultMonth(new Date()))
  const wanted = parseLight(params.get('light'))
  // Light modes only exist as a computed layer, so they always show it.
  const ground = useGround(month, wanted, showGround || wanted !== 'hours')
  const light: Light = ground.state === 'unavailable' ? 'hours' : wanted
  const computed = ground.state === 'ready' ? ground.ground : null
  const bedLight = useMemo(
    () => (data && computed && computed.light !== 'hours' ? bedStats(data.beds, computed.model, computed.values) : null),
    [data, computed],
  )

  if (!data) return <p className="muted">Loading the garden…</p>
  const bedId = data.beds.some(b => b.id === params.get('bed')) ? params.get('bed')! : data.beds[0].id
  const bed = data.beds.find(b => b.id === bedId)!
  const hours = (b: string, m: number) => data.monthly[b]?.[String(m)] ?? 0

  function go(patch: { bed?: string; month?: number; light?: Light }) {
    const next = new URLSearchParams(params)
    if (patch.bed !== undefined) next.set('bed', patch.bed)
    if (patch.month !== undefined) next.set('month', String(patch.month))
    if (patch.light === 'hours') next.delete('light')
    else if (patch.light !== undefined) next.set('light', patch.light)
    setParams(next)
  }

  const weatherWhen = `${monthName(month)} ${weatherYearFor(month)}`
  let note = ''
  if (ground.state === 'computing')
    note = light === 'weather' ? `Getting ${weatherWhen} weather from Open-Meteo…` : 'Working out every half metre…'
  else if (ground.state === 'error')
    note = light === 'weather' ? `Couldn't get the weather (${ground.message}). Try again later.` : `Couldn't work it out (${ground.message}).`
  else if (ground.state === 'ready')
    note =
      light === 'hours'
        ? `Every half metre, averaged over ${monthName(month)}. Beds show the saved figures.`
        : light === 'clear'
          ? `Daily light on a clear day in ${monthName(month)}, in mol/m², direct sun and open sky together.`
          : `Daily light through ${weatherWhen}, in mol/m², from recorded sunshine and cloud (Open-Meteo).`
  const unit = light === 'hours' ? 'Hours of direct sun a day' : 'Daily light, mol/m² a day'

  return (
    <div className="plan-layout">
      <div className="plan-main">
        <section className="card pad" aria-label="Bed map">
          <div className="card-head">
            <h2>{light === 'hours' ? 'Sun' : 'Light'} in {monthName(month)}</h2>
            <div className="segmented" role="group" aria-label="Month">
              {MONTHS.map(m => (
                <button
                  key={m}
                  type="button"
                  data-month={m}
                  aria-label={monthName(m)}
                  aria-pressed={m === month}
                  onClick={() => go({ month: m })}
                >
                  {monthName(m, 'short')}
                </button>
              ))}
            </div>
          </div>
          {ground.state !== 'unavailable' && (
            <div className="segmented light-modes" role="group" aria-label="Show">
              {LIGHTS.map(l => (
                <button key={l.id} type="button" aria-pressed={l.id === light} onClick={() => go({ light: l.id })}>
                  {l.label}
                </button>
              ))}
            </div>
          )}
          <BedMap
            beds={data.beds}
            light={light}
            value={b => (light === 'hours' ? hours(b, month) : (bedLight?.[b]?.mean ?? null))}
            month={month}
            selected={bedId}
            onSelect={b => go({ bed: b })}
            ground={ground.state === 'off' || ground.state === 'unavailable' ? undefined : computed}
          />
          {ground.state !== 'unavailable' && (
            <div className="ground-note">
              {light === 'hours' && (
                <label>
                  <input type="checkbox" checked={showGround} onChange={e => setShowGround(e.target.checked)} />
                  Sun on the ground
                </label>
              )}
              {note && <span role="status">{note}</span>}
            </div>
          )}
          <ul className="legend" aria-label={unit}>
            {groundSteps(light).map((step, i) => (
              <li key={step.min}>
                <span className="swatch" style={{ background: ramp(RAMP_STEPS[i].min).fill }} aria-hidden="true" />
                {step.label}
              </li>
            ))}
          </ul>
        </section>

        <section className="card pad" aria-label="Sun by month">
          <div className="card-head">
            <h2>Every bed, March to October</h2>
            <p className="muted small">Hours of direct sun a day</p>
          </div>
          <HeatGrid
            beds={data.beds}
            hours={hours}
            bed={bedId}
            month={month}
            onSelect={(b, m) => go({ bed: b, month: m })}
          />
        </section>
      </div>

      <Inspector
        bed={bed}
        month={month}
        hours={m => hours(bedId, m)}
        sun={data.direction[bedId]?.[String(month)]}
        plan={planting?.beds.find(b => b.id === bedId)}
        plants={plants}
        onMonth={m => go({ month: m })}
      />
    </div>
  )
}
