import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useGarden } from '../store/useGarden'
import { groundSteps, weatherYearFor, type Light } from '../sun/ground'
import { bedStats } from '../sun/lab/beds'
import { RAMP_STEPS, ramp } from '../sun/ramp'
import { BedMap } from './plan/BedMap'
import { BedPlanner } from './plan/BedPlanner'
import { BedTiles } from './plan/BedTiles'
import { Filmstrip } from './plan/Filmstrip'
import { FocusCards } from './plan/FocusCards'
import { makeFocus } from './plan/focus'
import { MonthScrubber } from './plan/MonthScrubber'
import { defaultMonth, monthName, parseMonth, rememberMonth, storedMonth } from './plan/month'
import { useGround } from './plan/useGround'

const LIGHTS: { id: Light; label: string }[] = [
  { id: 'hours', label: 'Sun hours' },
  { id: 'clear', label: 'Clear-sky light' },
  { id: 'weather', label: 'Real weather' },
]

const parseLight = (s: string | null): Light => (s === 'clear' || s === 'weather' ? s : 'hours')

type View = 'months' | 'map' | 'planner'
const VIEWS: { id: View; label: string }[] = [
  { id: 'months', label: 'Month by month' },
  { id: 'map', label: 'Sun map' },
  { id: 'planner', label: 'Bed planner' },
]
const parseView = (s: string | null): View => (s === 'map' || s === 'planner' ? s : 'months')

/** Plan and sun, the home screen. URL state: ?bed=A4&month=7&light=clear&view=map|planner (month by month when absent). */
export function PlanSun() {
  const data = useGarden(s => s.static)
  const planting = useGarden(s => s.planting)
  const seeds = useGarden(s => s.seeds)
  const [params, setParams] = useSearchParams()
  const [showGround, setShowGround] = useState(true)
  const month = parseMonth(params.get('month'), storedMonth() ?? defaultMonth(new Date()))
  useEffect(() => rememberMonth(month), [month])
  const wanted = parseLight(params.get('light'))
  // Light modes only exist as a computed layer, so they always show it.
  const ground = useGround(month, wanted, showGround || wanted !== 'hours')
  const light: Light = ground.state === 'unavailable' ? 'hours' : wanted
  const computed = ground.state === 'ready' ? ground.ground : null
  const bedLight = useMemo(
    () => (data && computed && computed.light !== 'hours' ? bedStats(data.beds, computed.model, computed.values) : null),
    [data, computed],
  )
  const focus = useMemo(() => (data ? makeFocus(data, planting, seeds) : null), [data, planting, seeds])

  if (!data || !focus) return <p className="muted">Loading the garden…</p>
  const chosen = data.beds.some(b => b.id === params.get('bed')) ? params.get('bed')! : null
  const bedId = chosen ?? data.beds[0].id
  const view = parseView(params.get('view'))

  function go(patch: { bed?: string | null; month?: number; light?: Light; view?: View }) {
    const next = new URLSearchParams(params)
    if (patch.bed === null) next.delete('bed')
    else if (patch.bed !== undefined) next.set('bed', patch.bed)
    if (patch.month !== undefined) next.set('month', String(patch.month))
    if (patch.light === 'hours') next.delete('light')
    else if (patch.light !== undefined) next.set('light', patch.light)
    if (patch.view === 'months') next.delete('view')
    else if (patch.view !== undefined) next.set('view', patch.view)
    setParams(next, { replace: patch.month !== undefined && patch.bed === undefined && patch.view === undefined })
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

  const tabs = (
    <div className="segmented focus-tabs" role="tablist" aria-label="Sun pages">
      {VIEWS.map(v => (
        <button
          key={v.id}
          type="button"
          role="tab"
          aria-selected={v.id === view}
          aria-pressed={v.id === view}
          onClick={() => go({ view: v.id })}
        >
          {v.label}
        </button>
      ))}
    </div>
  )

  if (view === 'months')
    return (
      <div className="plan-focus">
        <div className="focus-head">
          <div>
            <p className="muted small">Plan › Sun</p>
            <h2 className="focus-title">How the light moves, month by month</h2>
            <p className="muted small">
              Direct sun per bed, hours a day. Step through the season or press play (← → work too). Tap a bed for what
              to plant there.
            </p>
          </div>
          {tabs}
        </div>
        <MonthScrubber
          data={data}
          planting={planting}
          seeds={seeds}
          focus={focus}
          month={month}
          bed={chosen}
          onMonth={m => go({ month: m })}
          onBed={b => go({ bed: b })}
        />
      </div>
    )

  return (
    <div className="plan-focus">
      <div className="focus-head">
        <div>
          <p className="muted small">Plan › Sun{view === 'planner' ? ' › Bed planner' : ''}</p>
          <h2 className="focus-title">
            Bed {bedId} in {monthName(month)}
          </h2>
        </div>
        {tabs}
      </div>

      <Filmstrip focus={focus} bed={bedId} month={month} onMonth={m => go({ month: m })} />

      {view === 'planner' ? (
        <BedPlanner
          beds={data.beds}
          focus={focus}
          shade={data.cropShade}
          bed={bedId}
          month={month}
          onBed={b => go({ bed: b })}
          onMonth={m => go({ month: m })}
        />
      ) : (
        <>
          <section className="card pad" aria-label="Bed map">
            <div className="card-head">
              <h2>
                {light === 'hours' ? 'Sun' : 'Light'} on the ground in {monthName(month)}
              </h2>
              {ground.state !== 'unavailable' && (
                <div className="segmented light-modes" role="group" aria-label="Show">
                  {LIGHTS.map(l => (
                    <button key={l.id} type="button" aria-pressed={l.id === light} onClick={() => go({ light: l.id })}>
                      {l.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <BedMap
              beds={data.beds}
              light={light}
              value={b => (light === 'hours' ? focus.hours(b, month) : (bedLight?.[b]?.mean ?? null))}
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
          <BedTiles beds={data.beds} focus={focus} bed={bedId} month={month} onBed={b => go({ bed: b })} />
          <FocusCards focus={focus} bed={bedId} month={month} sun={data.direction[bedId]?.[String(month)]} />
        </>
      )}
    </div>
  )
}
