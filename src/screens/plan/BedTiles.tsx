import type { Bed } from '../../data/types'
import { ramp } from '../../sun/ramp'
import { STATUS, STATUS_WORD, isRound, itemsLine, tileRows, type Focus } from './focus'
import { MONTHS, formatHours, monthName } from './month'

/** Every bed as an equal tile: its fit, its sun through the season, and what is planned. */
export function BedTiles(props: {
  beds: Bed[]
  focus: Focus
  bed: string
  month: number
  onBed: (id: string) => void
}) {
  const { beds, focus, bed, month, onBed } = props
  return (
    <section className="card pad tiles" aria-label="Beds">
      <div className="card-head">
        <h2>All beds · {monthName(month)}</h2>
        <p className="muted small">Each bar is one month, March to October. Tap a bed to focus it.</p>
      </div>
      <div className="tiles-scroll">
        <div className="tiles-grid">
          {tileRows(beds).map((row, r) => (
            <div className="tiles-row" key={r}>
              {row.map((id, c) => {
                if (!id) return <div key={`gap${c}`} aria-hidden="true" />
                const h = focus.hours(id, month)
                const f = focus.fit(id, month)
                const on = id === bed
                return (
                  <button
                    key={id}
                    type="button"
                    className={`tile${on ? ' on' : ''}${isRound(beds, id) ? ' round' : ''}`}
                    aria-pressed={on}
                    aria-label={`Bed ${id}, ${formatHours(h)} hours`}
                    onClick={() => onBed(id)}
                  >
                    <span className="tile-top">
                      <strong>{id}</strong>
                      <span className="tile-status" style={{ color: STATUS[f.kind] }}>
                        <span className="dot" style={{ background: STATUS[f.kind] }} />
                        {STATUS_WORD[f.kind]}
                      </span>
                    </span>
                    <span className="tile-bars" aria-hidden="true">
                      {MONTHS.map(m => {
                        const x = focus.hours(id, m)
                        return (
                          <span
                            key={m}
                            className={m === month ? 'now' : undefined}
                            style={{ height: `${Math.min(100, Math.round((x / 10.5) * 100))}%`, background: ramp(x).fill }}
                          />
                        )
                      })}
                    </span>
                    <span className="tile-foot">
                      <span className="tile-crop">{itemsLine(focus.items(id, month), 1, 'Empty')}</span>
                      <strong>{formatHours(h)} h</strong>
                    </span>
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
