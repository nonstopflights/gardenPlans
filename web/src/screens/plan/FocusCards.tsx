import { Link } from 'react-router'
import type { MonthSun } from '../../data/types'
import { needText, statusText } from '../../sun/suggest'
import { STATUS, type Focus } from './focus'
import { formatHours, monthName, seasonForMonth } from './month'

export const BIN_NAMES = ['Before 10', '10 to 12', '12 to 2', '2 to 4', 'After 4'] as const

const span = (from: number, to: number) =>
  from === to ? monthName(from, 'short') : `${monthName(from, 'short')} to ${monthName(to, 'short')}`

/** The focused bed in a month: what is planned and whether it gets its sun, what to sow, and when the sun comes. */
export function FocusCards(props: { focus: Focus; bed: string; month: number; sun: MonthSun | undefined }) {
  const { focus, bed, month, sun } = props
  const season = seasonForMonth(month)
  const h = focus.hours(bed, month)
  const items = focus.items(bed, month)
  const f = focus.fit(bed, month)
  const picks = focus.picks(bed, month)

  const verdict =
    f.kind === 'short' && f.need
      ? `Short by ${formatHours(f.by)} h of the ${needText(f.need)} these crops want.`
      : f.kind === 'over' && f.need
        ? `More sun than these crops like (${needText(f.need)}).`
        : f.kind === 'ok'
          ? 'Gets the sun the planned crops need.'
          : 'No sun target for what is planned.'

  const bins = sun?.bins ?? [0, 0, 0, 0, 0]
  const best = bins.indexOf(Math.max(...bins))

  return (
    <div className="focus-cards">
      <section className="card pad focus-card" aria-label="Planned">
        <div className="card-head">
          <h2>
            Planned for {bed} this {season}
          </h2>
          <Link className="small" to={`/season?bed=${bed}&season=${season}`}>
            Edit season
          </Link>
        </div>
        {items.length > 0 && (
          <p className="verdict" style={{ color: f.kind === 'none' ? '#6B6B70' : STATUS[f.kind] }}>
            {verdict}
          </p>
        )}
        {items.length === 0 ? (
          <p className="muted">Nothing planned this season.</p>
        ) : (
          <ul className="plan-items">
            {items.map((it, i) => {
              const g = focus.itemFit(it, h)
              return (
                <li key={`${it.name}${i}`}>
                  <span>
                    {it.name} <span className="muted small">· {it.height}</span>
                  </span>
                  <span className="plan-fit" style={{ color: g.kind === 'none' ? '#6B6B70' : STATUS[g.kind] }}>
                    {statusText(g)}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <section className="card pad focus-card" aria-label="Best picks">
        <h2>Best to sow or set out in {monthName(month)}</h2>
        {picks.length === 0 ? (
          <p className="muted small">
            {month >= 9
              ? 'Too late for anything in your seed box to mature here.'
              : 'Nothing in your seed box fits this bed’s sun and the calendar this month.'}
          </p>
        ) : (
          <ol className="picks">
            {picks.map((s, i) => (
              <li key={s.seed.id}>
                <span className="pick-rank" aria-hidden="true">
                  {i + 1}
                </span>
                <span>
                  <strong>{s.label}</strong>
                  <span className="muted small">
                    {formatHours(s.avg)} h over {span(month, s.until)}, wants {needText(s.need)}. Ready about{' '}
                    {monthName(s.ready.month, 'short')} {s.ready.day}. {s.have ? 'In your seed box.' : 'On your wish list.'}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="card pad focus-card" aria-label="Sun by time of day">
        <h2>When the sun lands</h2>
        <ul className="sun-bins">
          {BIN_NAMES.map((name, i) => (
            <li key={name}>
              <span className="muted">{name}</span>
              <span className="bin-track">
                <span style={{ width: `${Math.min(100, Math.round((bins[i] / 3.9) * 100))}%` }} />
              </span>
              <span className="bin-h">{formatHours(bins[i])} h</span>
            </li>
          ))}
        </ul>
        {sun && (
          <p className="muted small">
            Most sun {BIN_NAMES[best].toLowerCase()}.{' '}
            {bins[3] + bins[4] < 1 ? 'Afternoons are shaded here.' : 'Gets afternoon sun too.'}
          </p>
        )}
      </section>
    </div>
  )
}
