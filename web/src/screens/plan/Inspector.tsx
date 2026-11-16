import { Link } from 'react-router'
import type { Bed, BedPlan, MonthSun, Plant, Slot } from '../../data/types'
import { ramp } from '../../sun/ramp'
import { MONTHS, formatHours, monthName, seasonForMonth } from './month'

export const BIN_LABELS = ['Before 10', '10–12', '12–2', '2–4', 'After 4'] as const

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

export const plantLabel = (p: Plant): string => (p.variety.trim() === '' ? p.name : `${p.name} ${p.variety}`)

function SlotText({ slot }: { slot: Slot | undefined }) {
  if (!slot) return <p className="muted">No plan yet</p>
  if ('resting' in slot && slot.resting) {
    return (
      <p>
        <span className="tag">Resting</span>
        {slot.note ? <span className="muted"> {slot.note}</span> : null}
      </p>
    )
  }
  return (
    <p>
      {'crop' in slot ? slot.crop : ''}
      {slot.note ? <span className="muted"> · {slot.note}</span> : null}
    </p>
  )
}

export function Inspector(props: {
  bed: Bed
  month: number
  hours: (month: number) => number
  sun: MonthSun | undefined
  plan: BedPlan | undefined
  plants: Plant[]
  onMonth: (m: number) => void
}) {
  const { bed, month, hours, sun, plan, plants, onMonth } = props
  const season = seasonForMonth(month)
  const now = hours(month)
  const here = plants.filter(p => p.bed === bed.id && p.season === season)
  const size = bed.d !== undefined ? `${bed.d.toFixed(2)} m across` : `${bed.L?.toFixed(2)} × ${bed.W?.toFixed(2)} m`
  const maxBin = Math.max(1, ...(sun?.bins ?? [1]))

  return (
    <section className="card pad inspector" aria-label="Inspector">
      <div className="inspector-head">
        <div>
          <h2>Bed {bed.id}</h2>
          <p className="muted">
            {plan ? `${capital(plan.height)} · ` : ''}
            {size}
          </p>
        </div>
        <span className="sun-badge" style={{ background: ramp(now).fill, color: ramp(now).ink }}>
          {formatHours(now)} h
        </span>
      </div>
      <p className="muted small">Direct sun a day in {monthName(month)}</p>

      <h3 className="eyebrow">March to October</h3>
      <ul className="bars" aria-label="Hours by month">
        {MONTHS.map(m => {
          const h = hours(m)
          return (
            <li key={m} className={m === month ? 'current' : undefined}>
              <button
                type="button"
                className="bar-button"
                aria-label={`${monthName(m)}, ${formatHours(h)} hours`}
                aria-pressed={m === month}
                onClick={() => onMonth(m)}
              >
                <span className="bar-track">
                  <span className="bar" style={{ height: `${Math.min(100, (h / 11) * 100)}%`, background: ramp(h).fill }} />
                </span>
                <span className="bar-label">{monthName(m, 'short').charAt(0)}</span>
              </button>
            </li>
          )
        })}
      </ul>

      <h3 className="eyebrow">Time of day, {monthName(month)}</h3>
      <table className="bins">
        <caption className="visually-hidden">Sun by time of day</caption>
        <tbody>
          {BIN_LABELS.map((label, i) => {
            const h = sun?.bins[i] ?? 0
            return (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td className="bin-track">
                  <span className="bin" style={{ width: `${(h / maxBin) * 100}%` }} />
                </td>
                <td className="bin-hours">{formatHours(h)} h</td>
              </tr>
            )
          })}
        </tbody>
      </table>

      <h3 className="eyebrow">{capital(season)} 2027</h3>
      <SlotText slot={plan?.[season]} />
      <Link className="button" to={`/season?bed=${encodeURIComponent(bed.id)}&season=${season}`}>
        Edit season
      </Link>

      <h3 className="eyebrow">Plants here this {season}</h3>
      {here.length === 0 ? (
        <p className="muted">No plants placed here for {season}.</p>
      ) : (
        <ul className="plant-list">
          {here.map(p => (
            <li key={p.id}>
              <span>{plantLabel(p)}</span>
              {p.tray !== null && p.tray !== undefined ? <span className="muted">Tray {p.tray}</span> : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
