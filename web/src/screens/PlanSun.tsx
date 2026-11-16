import { useSearchParams } from 'react-router'
import { useGarden } from '../store/useGarden'
import { RAMP_STEPS, ramp } from '../sun/ramp'
import { BedMap } from './plan/BedMap'
import { HeatGrid } from './plan/HeatGrid'
import { Inspector } from './plan/Inspector'
import { MONTHS, defaultMonth, monthName, parseMonth } from './plan/month'

/** Plan and sun, the home screen. URL state: ?bed=A4&month=7. */
export function PlanSun() {
  const data = useGarden(s => s.static)
  const planting = useGarden(s => s.planting)
  const plants = useGarden(s => s.plants)
  const [params, setParams] = useSearchParams()

  if (!data) return <p className="muted">Loading the garden…</p>

  const month = parseMonth(params.get('month'), defaultMonth(new Date()))
  const bedId = data.beds.some(b => b.id === params.get('bed')) ? params.get('bed')! : data.beds[0].id
  const bed = data.beds.find(b => b.id === bedId)!
  const hours = (b: string, m: number) => data.monthly[b]?.[String(m)] ?? 0

  function go(patch: { bed?: string; month?: number }) {
    const next = new URLSearchParams(params)
    if (patch.bed !== undefined) next.set('bed', patch.bed)
    if (patch.month !== undefined) next.set('month', String(patch.month))
    setParams(next)
  }

  return (
    <div className="plan-layout">
      <div className="plan-main">
        <section className="card pad" aria-label="Bed map">
          <div className="card-head">
            <h2>Sun in {monthName(month)}</h2>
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
          <BedMap
            beds={data.beds}
            hours={b => hours(b, month)}
            month={month}
            selected={bedId}
            onSelect={b => go({ bed: b })}
          />
          <ul className="legend" aria-label="Hours of direct sun a day">
            {RAMP_STEPS.map(step => (
              <li key={step.min}>
                <span className="swatch" style={{ background: ramp(step.min).fill }} aria-hidden="true" />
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
