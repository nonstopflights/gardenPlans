import { useEffect, useRef, useState } from 'react'
import { ramp } from '../../sun/ramp'
import { STATUS, firstWord, type Focus } from './focus'
import { MONTHS, formatHours, monthName } from './month'

/** The eight months for one bed: its sun, how the plan fits, and what to try. Plays through the season. */
export function Filmstrip(props: { focus: Focus; bed: string; month: number; onMonth: (m: number) => void }) {
  const { focus, bed, month, onMonth } = props
  const [playing, setPlaying] = useState(false)
  // The interval reads the latest month and callback without restarting on every tick.
  const latest = useRef({ month, onMonth })
  useEffect(() => {
    latest.current = { month, onMonth }
  })
  useEffect(() => {
    if (!playing) return
    const t = setInterval(() => {
      const { month: m, onMonth: go } = latest.current
      go(m >= 10 ? 3 : m + 1)
    }, 1100)
    return () => clearInterval(t)
  }, [playing])

  return (
    <section className="card film" aria-label="Month filmstrip">
      <div className="film-row">
        <button
          type="button"
          className="film-play"
          aria-label={playing ? 'Pause' : 'Play through the months'}
          aria-pressed={playing}
          onClick={() => setPlaying(p => !p)}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
            {playing ? (
              <>
                <rect x="3" y="2" width="3.5" height="12" rx="1" fill="currentColor" />
                <rect x="9.5" y="2" width="3.5" height="12" rx="1" fill="currentColor" />
              </>
            ) : (
              <path d="M4 2.5v11l10-5.5-10-5.5Z" fill="currentColor" />
            )}
          </svg>
        </button>
        <div className="film-months" role="group" aria-label="Month">
          {MONTHS.map(m => {
            const h = focus.hours(bed, m)
            const c = ramp(h)
            const pick = focus.picks(bed, m)[0]
            return (
              <button
                key={m}
                type="button"
                className="film-month"
                data-month={m}
                aria-label={monthName(m)}
                aria-pressed={m === month}
                onClick={() => onMonth(m)}
                style={{ background: c.fill, color: c.ink }}
              >
                <span className="film-top">
                  <span className="film-name">{monthName(m, 'short')}</span>
                  <span className="dot ringed" style={{ background: STATUS[focus.fit(bed, m).kind] }} />
                </span>
                <span className="film-hours">
                  {formatHours(h)}
                  <small> h</small>
                </span>
                <span className="film-pick">{pick ? `Try ${firstWord(pick.label)}` : 'No new sowing'}</span>
              </button>
            )
          })}
        </div>
      </div>
      <div className="film-scrub">
        <input
          type="range"
          min={3}
          max={10}
          step={1}
          value={month}
          aria-label="Scrub months"
          aria-valuetext={monthName(month)}
          onChange={e => onMonth(Number(e.target.value))}
        />
      </div>
    </section>
  )
}
