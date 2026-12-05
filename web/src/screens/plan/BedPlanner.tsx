import type { Bed } from '../../data/types'
import { ramp } from '../../sun/ramp'
import { bandOf, cropShadeFor, type CropShade, type PlanItem } from '../../sun/suggest'
import { firstWord, isRound, itemsLine, tileRows, type Focus } from './focus'
import { MONTHS, formatHours, monthName } from './month'

const FAMILY_COLOUR: Record<string, string> = {
  tomato: '#C0352B',
  pepper: '#D46A1F',
  bean: '#5B8C3A',
  brassica: '#2F6B5E',
  lettuce: '#7FB24A',
}
const HEIGHT_COLOUR = { tall: '#6B5B3E', medium: '#8C7A55', short: '#A6976F' } as const
const SIZE = { tall: 64, medium: 50, short: 38 } as const
// The visible label is the height alone: the North edge and South edge lines already sit around the bed.
const BANDS = ['North edge · tall', 'Middle · medium', 'South edge · short']

/** Two letters for a plant circle: initials of two words, else the first two letters. */
function abbr(name: string): string {
  const w = name.replace(/[^A-Za-z ]/g, '').split(' ').filter(Boolean)
  return ((w[0] ?? '').slice(0, 1) + (w[1] ? w[1].slice(0, 1) : (w[0] ?? '').slice(1, 2))).toUpperCase()
}

type Placed = PlanItem & { idea: boolean }

/** A bed seen from above with its crops by height: tall on the north edge, short at the front. */
export function BedPlanner(props: {
  beds: Bed[]
  focus: Focus
  shade: CropShade
  bed: string
  month: number
  onBed: (id: string) => void
  onMonth: (m: number) => void
}) {
  const { beds, focus, shade, bed, month, onBed, onMonth } = props
  const round = isRound(beds, bed)
  const h = focus.hours(bed, month)

  const placed: Placed[] = focus.items(bed, month).map(i => ({ ...i, idea: false }))
  if (placed.length < 3) {
    for (const s of focus.picks(bed, month)) {
      if (placed.length >= 4) break
      placed.push({ name: s.label, height: s.height, family: s.family, idea: true })
    }
  }

  const casts: string[] = []
  const gets: string[] = []
  for (const m of [6, 8]) {
    const { received, cast } = cropShadeFor(shade, m, bed)
    for (const c of cast) casts.push(`${c.bed} ${formatHours(c.hours)} h in ${monthName(m)}`)
    for (const r of received) gets.push(`${r.bed} takes ${formatHours(r.hours)} h in ${monthName(m)}`)
  }
  const shadeNote =
    [casts.length ? `Tall crops here shade ${casts.join(', ')}.` : '', gets.length ? `Shade from neighbours: ${gets.join(', ')}.` : '']
      .filter(Boolean)
      .join(' ') || 'No crop shading between this bed and its neighbours.'

  return (
    <div className="planner">
      <aside className="card planner-beds" aria-label="Pick a bed">
        <h2>Beds</h2>
        {tileRows(beds).map((row, r) => (
          <div className="mini-row" key={r}>
            {row.map((id, c) => {
              if (!id) return <span key={`gap${c}`} aria-hidden="true" />
              const t = ramp(focus.hours(id, month))
              return (
                <button
                  key={id}
                  type="button"
                  className={`mini${isRound(beds, id) ? ' round' : ''}${id === bed ? ' on' : ''}`}
                  aria-pressed={id === bed}
                  aria-label={`Bed ${id}`}
                  onClick={() => onBed(id)}
                  style={{ background: t.fill, color: t.ink }}
                >
                  {id}
                </button>
              )
            })}
          </div>
        ))}
        <p className="muted small">
          Colour is sun in {monthName(month)}. Every bed is drawn the same size so you can compare them.
        </p>
      </aside>

      <div className="planner-main">
        <section className="card pad" aria-label="Bed layout">
          <div className="card-head">
            <h2>Where things go in {bed}</h2>
            <p className="muted small">
              {monthName(month)} · {formatHours(h)} h of sun · dashed rings are suggestions for open space
            </p>
          </div>
          <div className="planner-north">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path d="M12 3l5 14-5-3-5 3 5-14Z" fill="currentColor" />
            </svg>
            North edge
          </div>
          <div className={`bed-top${round ? ' round' : ''}`}>
            {BANDS.map((label, band) => (
              <div className="band" key={label} role="group" aria-label={label}>
                <span className="band-label">{label.split(' · ')[1]}</span>
                {placed
                  .filter(p => bandOf(p.height) === band)
                  .map((p, i) => {
                    const size = SIZE[p.height]
                    const colour = (p.family && FAMILY_COLOUR[p.family]) || HEIGHT_COLOUR[p.height]
                    return (
                      <span className={`plant${p.idea ? ' idea' : ''}`} key={`${p.name}${i}`}>
                        <span
                          className="plant-dot"
                          aria-hidden="true"
                          style={{ width: size, height: size, background: p.idea ? 'transparent' : colour }}
                        >
                          {p.idea ? '' : abbr(p.name)}
                        </span>
                        <span className="plant-name">{p.idea ? `${p.name} (idea)` : p.name}</span>
                      </span>
                    )
                  })}
              </div>
            ))}
          </div>
          <p className="muted small">South edge · front of the bed, where you work from</p>
        </section>

        <section className="card pad" aria-label="Bed through the season">
          <h2>{bed} month by month</h2>
          <div className="season-strip">
            {MONTHS.map(m => {
              const g = focus.fit(bed, m)
              const s = focus.picks(bed, m)[0]
              const tip =
                g.kind === 'short'
                  ? { text: `Short ${formatHours(g.by)} h`, colour: '#C0352B' }
                  : s
                    ? { text: `Could sow ${firstWord(s.label)}`, colour: '#1F7A4D' }
                    : { text: `${formatHours(focus.hours(bed, m))} h`, colour: '#6B6B70' }
              return (
                <button
                  key={m}
                  type="button"
                  className="strip-month"
                  aria-pressed={m === month}
                  aria-label={`${monthName(m)} in ${bed}`}
                  onClick={() => onMonth(m)}
                >
                  <strong>{monthName(m, 'short')}</strong>
                  <span>{itemsLine(focus.items(bed, m), 2, 'Open')}</span>
                  <span className="strip-tip" style={{ color: tip.colour }}>
                    {tip.text}
                  </span>
                </button>
              )
            })}
          </div>
          <p className="muted small">{shadeNote}</p>
        </section>
      </div>
    </div>
  )
}
