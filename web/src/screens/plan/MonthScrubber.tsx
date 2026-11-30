import { useEffect, useMemo, useRef, useState } from 'react'
import type { Planting, Seed, StaticData } from '../../data/types'
import { sunScale } from '../../sun/ramp'
import { needText, suggest, type Suggestion } from '../../sun/suggest'
import { itemsLine, tileRows, type Focus } from './focus'
import { MONTHS, formatHours, monthName } from './month'

const BINS = ['Before 10', '10 to 12', '12 to 2', '2 to 4', 'After 4']
const HEIGHT_SHORT = { tall: 'Tall', medium: 'Med', short: 'Short' } as const
const HEIGHT_LONG = { tall: 'Tall crops', medium: 'Medium crops', short: 'Short crops' } as const
const SEASONS = [
  { label: 'Spring', month: 4 },
  { label: 'Summer', month: 7 },
  { label: 'Fall', month: 9 },
]
const SET_OUT = new Set(['tomato', 'pepper', 'eggplant'])

type Change = { text: string; kind: 'gain' | 'loss' | 'flat' }

/** "▲ 1.2" / "▼ 0.4" / "± 0" against last month; null in the first month. */
function change(cur: number, prev: number | null): Change | null {
  if (prev === null) return null
  const d = cur - prev
  if (Math.abs(d) < 0.05) return { text: '± 0', kind: 'flat' }
  return d > 0 ? { text: `▲ ${formatHours(d)}`, kind: 'gain' } : { text: `▼ ${formatHours(-d)}`, kind: 'loss' }
}

const prevOf = (m: number) => (m > MONTHS[0] ? m - 1 : null)
const wrap = (m: number) => (m > 10 ? 3 : m < 3 ? 10 : m)

/**
 * Plan › Sun as a month scrubber: every bed as an equal tile coloured by its sun, stepped or played
 * through March to October, with the garden's numbers beside it. A bed opens a sheet with its season.
 */
export function MonthScrubber(props: {
  data: StaticData
  planting: Planting | null
  seeds: Seed[]
  focus: Focus
  month: number
  bed: string | null
  onMonth: (m: number) => void
  onBed: (b: string | null) => void
}) {
  const { data, planting, seeds, focus, month, bed, onMonth, onBed } = props
  const [playing, setPlaying] = useState(false)
  const latest = useRef({ month, onMonth, bed, onBed })
  useEffect(() => {
    latest.current = { month, onMonth, bed, onBed }
  })
  useEffect(() => {
    if (!playing) return
    const t = setInterval(() => latest.current.onMonth(wrap(latest.current.month + 1)), 1100)
    return () => clearInterval(t)
  }, [playing])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
      const { month: m, onMonth: go, bed: open, onBed: pick } = latest.current
      if (e.key === 'ArrowRight') go(wrap(m + 1))
      else if (e.key === 'ArrowLeft') go(wrap(m - 1))
      else if (e.key === 'Escape' && open) pick(null)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  const ids = data.beds.map(b => b.id)
  const garden = useMemo(
    () => new Map<number, number>(MONTHS.map(m => [m, ids.reduce((a, id) => a + focus.hours(id, m), 0) / ids.length])),
    [focus, ids.join()], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const heightOf = (id: string) => planting?.beds.find(b => b.id === id)?.height
  const prev = prevOf(month)
  const now = ids.map(id => ({ id, h: focus.hours(id, month), d: prev ? focus.hours(id, month) - focus.hours(id, prev) : 0 }))
  const sorted = [...now].sort((a, b) => b.h - a.h)
  const movers = prev ? [...now].sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 4) : []
  const gAvg = garden.get(month) ?? 0
  const gChange = change(gAvg, prev ? (garden.get(prev) ?? 0) : null)

  // Sparkline of the garden average.
  const X = (i: number) => 6 + i * (228 / 7)
  const Y = (v: number) => 52 - (v / 11) * 48
  const pts = MONTHS.map((m, i) => `${X(i).toFixed(1)},${Y(garden.get(m) ?? 0).toFixed(1)}`)
  const mi = MONTHS.indexOf(month as (typeof MONTHS)[number])

  return (
    <div className="scrub">
      <section className="card scrub-bar" aria-label="Months">
        <div className="scrub-ctrls">
          <button type="button" className="ibtn" aria-label="Previous month" onClick={() => onMonth(wrap(month - 1))}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m15 18-6-6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <button
            type="button"
            className="ibtn primary"
            aria-label={playing ? 'Pause' : 'Play through the months'}
            aria-pressed={playing}
            onClick={() => setPlaying(p => !p)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
              {playing ? (
                <>
                  <rect x="6" y="5" width="4" height="14" rx="1" />
                  <rect x="14" y="5" width="4" height="14" rx="1" />
                </>
              ) : (
                <path d="M7 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 7 5.5z" />
              )}
            </svg>
          </button>
          <button type="button" className="ibtn" aria-label="Next month" onClick={() => onMonth(wrap(month + 1))}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m9 18 6-6-6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
        <div className="scrub-months" role="group" aria-label="Month">
          {MONTHS.map(m => {
            const avg = garden.get(m) ?? 0
            return (
              <button
                key={m}
                type="button"
                className="scrub-month"
                data-month={m}
                aria-label={monthName(m)}
                aria-pressed={m === month}
                onClick={() => onMonth(m)}
              >
                <span className="ml">{monthName(m, 'short')}</span>
                <span className="sw" style={{ background: sunScale(avg).fill }} aria-hidden="true" />
                <span className="mh">{formatHours(avg)} h</span>
              </button>
            )
          })}
        </div>
      </section>

      <div className="scrub-main">
        <section className="card pad" aria-label="Beds">
          <div className="scrub-head">
            <h2>{monthName(month)} — beds</h2>
            <p className="muted small">
              Big number is direct sun per day. The chip is the change from{' '}
              {prev ? monthName(prev) : 'the start of the season'}.
            </p>
          </div>
          {tileRows(data.beds).map((row, r) => (
            <div key={r}>
              <p className="scrub-rowlab">Row {String.fromCharCode(65 + r)}</p>
              <div className="scrub-grid">
                {row.map((id, i) => {
                  if (!id)
                    return (
                      <div key={`gap${i}`} className="scrub-empty" aria-hidden="true">
                        open
                      </div>
                    )
                  const h = focus.hours(id, month)
                  const c = sunScale(h)
                  const ch = change(h, prev ? focus.hours(id, prev) : null)
                  const ht = heightOf(id)
                  return (
                    <button
                      key={id}
                      type="button"
                      className="scrub-tile"
                      aria-pressed={id === bed}
                      aria-label={`Bed ${id}, ${monthName(month)}, ${formatHours(h)} hours`}
                      onClick={() => onBed(id)}
                      style={{ background: c.fill, color: c.ink }}
                    >
                      <span className="tid">
                        {id}
                        {ht && <span className="tht">{HEIGHT_SHORT[ht]}</span>}
                      </span>
                      <span className="thr">
                        {formatHours(h)}
                        <small>h</small>
                      </span>
                      <span className={`chip ${ch?.kind ?? 'flat'}`}>{ch?.text ?? 'first month'}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
          <div className="scrub-legend">
            <span>Sun per day</span>
            <div>
              <div className="scrub-ramp" aria-hidden="true" />
              <div className="scrub-ticks">
                <span>0</span>
                <span>3</span>
                <span>6</span>
                <span>8.5</span>
                <span>10.5 h</span>
              </div>
            </div>
            <span className="dl gain push">▲ more sun</span>
            <span className="dl loss">▼ less sun</span>
          </div>
        </section>

        <div className="scrub-side">
          <section className="card pad" aria-label="Garden average">
            <p className="muted small">Garden average · {monthName(month)}</p>
            <div className="scrub-bigrow">
              <span className="scrub-big">
                {formatHours(gAvg)}
                <small>h / day</small>
              </span>
              {gChange && <span className={`dl ${gChange.kind}`}>{gChange.text}</span>}
            </div>
            <svg className="scrub-spark" viewBox="0 0 240 56" preserveAspectRatio="none" aria-hidden="true">
              <polyline points={`${X(0).toFixed(1)},56 ${pts.join(' ')} ${X(7).toFixed(1)},56`} fill="#fde68a" fillOpacity=".45" />
              <polyline points={pts.join(' ')} fill="none" stroke="#d97706" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
              <line x1={X(mi)} x2={X(mi)} y1="0" y2="56" stroke="currentColor" strokeOpacity=".2" strokeDasharray="2 3" />
              <circle cx={X(mi)} cy={Y(gAvg)} r="4" fill="#d97706" stroke="#fff" strokeWidth="2" />
            </svg>
            <div className="scrub-sparkx muted">
              {MONTHS.map(m => (
                <span key={m}>{monthName(m, 'short')}</span>
              ))}
            </div>
          </section>

          <section className="card pad" aria-label="This month">
            <div className="kv">
              <span className="muted">Beds with 8 h or more</span>
              <b>
                {now.filter(o => o.h >= 8).length} of {now.length}
              </b>
            </div>
            <div className="kv">
              <span className="muted">Brightest</span>
              <b>
                {sorted[0].id} · {formatHours(sorted[0].h)} h
              </b>
            </div>
            <div className="kv">
              <span className="muted">Dimmest</span>
              <b>
                {sorted[sorted.length - 1].id} · {formatHours(sorted[sorted.length - 1].h)} h
              </b>
            </div>
          </section>

          <section className="card pad" aria-label="Biggest changes">
            <h3 className="scrub-h3">Biggest changes</h3>
            {prev ? (
              <>
                <p className="muted small">
                  {monthName(prev)} to {monthName(month)}
                </p>
                <ul className="scrub-movers">
                  {movers.map(o => {
                    const was = focus.hours(o.id, prev)
                    const ch = change(o.h, was)!
                    return (
                      <li key={o.id}>
                        <button type="button" className="mover" onClick={() => onBed(o.id)}>
                          <span className="sq" style={{ background: sunScale(o.h).fill }} aria-hidden="true" />
                          <span className="mid">{o.id}</span>
                          <span className="mtx muted">
                            {formatHours(was)} → {formatHours(o.h)} h
                          </span>
                          <span className={`dl ${ch.kind}`}>{ch.text}</span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </>
            ) : (
              <p className="muted small">March is the first month in the model.</p>
            )}
          </section>
        </div>
      </div>

      {bed && (
        <BedSheet
          data={data}
          seeds={seeds}
          focus={focus}
          bed={bed}
          month={month}
          height={heightOf(bed)}
          onMonth={onMonth}
          onClose={() => onBed(null)}
        />
      )}
    </div>
  )
}

function BedSheet(props: {
  data: StaticData
  seeds: Seed[]
  focus: Focus
  bed: string
  month: number
  height: keyof typeof HEIGHT_LONG | undefined
  onMonth: (m: number) => void
  onClose: () => void
}) {
  const { data, seeds, focus, bed, month, height, onMonth, onClose } = props
  const [shelfOnly, setShelfOnly] = useState(false)
  const close = useRef<HTMLButtonElement>(null)
  useEffect(() => close.current?.focus(), [bed])

  const h = focus.hours(bed, month)
  const c = sunScale(h)
  const peak = Math.max(...MONTHS.map(m => focus.hours(bed, m)))
  const bins = data.direction[bed]?.[String(month)]?.bins ?? []
  const title = bed === 'R' ? 'Round bed' : `Bed ${bed}`

  const groups = useMemo(() => {
    const pool = shelfOnly ? seeds.filter(s => s.status === 'current') : seeds
    return MONTHS.slice(0, -1)
      .map(m => ({
        month: m,
        picks: suggest({
          month: m,
          hours: mm => focus.hours(bed, mm),
          seeds: pool,
          needs: data.sunNeeds,
          frost: data.site.frost,
          limit: 4,
        }),
      }))
      .filter(g => g.picks.length > 0)
  }, [shelfOnly, seeds, bed, focus, data])

  return (
    <>
      <button type="button" className="scrub-scrim" aria-label="Close" tabIndex={-1} onClick={onClose} />
      <aside className="scrub-sheet" role="dialog" aria-modal="false" aria-label={title}>
        <div className="sh">
          <span className="badge" style={{ background: c.fill, color: c.ink }} aria-hidden="true">
            {bed}
          </span>
          <div>
            <h2>{title}</h2>
            <p className="muted small">
              {height ? `${HEIGHT_LONG[height]} · ` : ''}
              {formatHours(h)} h of sun in {monthName(month)} · peaks at {formatHours(peak)} h
            </p>
          </div>
          <button ref={close} type="button" className="x" aria-label="Close bed" onClick={onClose}>
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="sb">
          <section aria-label="Month by month">
            <h3>Month by month</h3>
            <div className="strip">
              {MONTHS.map(m => {
                const v = focus.hours(bed, m)
                const s = sunScale(v)
                const p = prevOf(m)
                return (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={m === month}
                    aria-label={`${monthName(m)}, ${formatHours(v)} hours`}
                    onClick={() => onMonth(m)}
                    style={{ background: s.fill, color: s.ink }}
                  >
                    <span className="a">{monthName(m, 'short')}</span>
                    <span className="b">{formatHours(v)}</span>
                    <span className="c">{p ? change(v, focus.hours(bed, p))!.text : '—'}</span>
                  </button>
                )
              })}
            </div>
          </section>

          <section aria-label="Sun by time of day">
            <h3>When the sun hits · {monthName(month)}</h3>
            <ul className="tod">
              {BINS.map((label, i) => {
                const v = bins[i] ?? 0
                return (
                  <li key={label}>
                    <span className="muted">{label}</span>
                    <span className="track" aria-hidden="true">
                      <span className="fill" style={{ width: `${Math.min(100, (v / 3.8) * 100).toFixed(0)}%` }} />
                    </span>
                    <b>{formatHours(v)} h</b>
                  </li>
                )
              })}
            </ul>
          </section>

          <section aria-label="Planned">
            <h3>This year's plan</h3>
            <div className="plan">
              {SEASONS.map(s => (
                <div key={s.label} className="pr">
                  <span className="muted">{s.label}</span>
                  <span>{itemsLine(focus.items(bed, s.month), 4, 'Resting')}</span>
                </div>
              ))}
            </div>
          </section>

          <section aria-label="Best starts">
            <div className="cal-h">
              <h3>Best starts for this bed</h3>
              <button
                type="button"
                className="sw-l"
                role="switch"
                aria-checked={shelfOnly}
                onClick={() => setShelfOnly(v => !v)}
              >
                On the shelf only <span className="switch" aria-hidden="true" />
              </button>
            </div>
            {groups.length === 0 ? (
              <p className="muted small">
                Nothing fits this bed's light.{shelfOnly ? ' Turn off "On the shelf only" to include the wish list.' : ''}
              </p>
            ) : (
              groups.map(g => (
                <div key={g.month} className="grp">
                  <div className="gm">
                    {monthName(g.month, 'short')}
                    <small>{formatHours(focus.hours(bed, g.month))} h sun</small>
                  </div>
                  <ul className="items">
                    {g.picks.map(p => (
                      <Start key={p.seed.id} pick={p} />
                    ))}
                  </ul>
                </div>
              ))
            )}
          </section>
        </div>
      </aside>
    </>
  )
}

function Start({ pick }: { pick: Suggestion }) {
  const verb = SET_OUT.has(pick.family) ? 'Set out' : 'Sow'
  return (
    <li className="it">
      <div className="t">
        {verb} {pick.label}
        <span className="tag good">Good fit</span>
        {!pick.have && <span className="tag wish">Wish list</span>}
      </div>
      <div className="m muted">
        <span>
          Ready about {monthName(pick.ready.month, 'short')} {pick.ready.day}
        </span>
        <span>
          {formatHours(pick.avg)} h avg · needs {needText(pick.need)}
        </span>
      </div>
    </li>
  )
}
