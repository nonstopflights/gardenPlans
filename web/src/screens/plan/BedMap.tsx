import { useRef } from 'react'
import type { Bed } from '../../data/types'
import { groundRamp, type Ground, type Light } from '../../sun/ground'
import { formatHours, monthName } from './month'
import { SunGround } from './SunGround'

/** The map's extent in metres: u from -13.9, v from -10.2, enough to hold every bed. */
export const MAP_W = 17.6
export const MAP_H = 5.6

export interface Projected {
  /** Centre of the bed on the page. */
  x: number
  y: number
  w: number
  h: number
  round: boolean
}

/** u/v metres to page units: x = (u + 13.9)·scale, y = (-10.2 - v)·scale. Beds are centred on (u, v). */
export function project(bed: Bed, scale: number): Projected {
  const round = bed.d !== undefined
  return {
    x: (bed.u + 13.9) * scale,
    y: (-10.2 - bed.v) * scale,
    w: (round ? bed.d! : bed.L ?? 0) * scale,
    h: (round ? bed.d! : bed.W ?? 0) * scale,
    round,
  }
}

const pct = (n: number, of: number) => `${(n / of) * 100}%`

export function BedMap(props: {
  beds: Bed[]
  /** The figure on each bed: hours of direct sun, or mol/m²/day of light; null while unknown. */
  value: (bed: string) => number | null
  /** What `value` and the ground measure. */
  light?: Light
  month: number
  selected: string
  onSelect: (bed: string) => void
  /** The computed ground layer: undefined leaves it out, null holds its place while computing. */
  ground?: Ground | null
}) {
  const { beds, value, light = 'hours', month, selected, onSelect, ground } = props
  const groundRef = useRef<HTMLDivElement>(null)
  return (
    <div className="bedmap">
      {ground !== undefined && <SunGround values={ground} ground={groundRef} across={MAP_W} />}
      <div className="bedmap-ground" ref={groundRef}>
        {beds.map(bed => {
          const p = project(bed, 1)
          const h = value(bed.id)
          const { fill, ink } = h === null ? { fill: 'var(--fill-strong)', ink: 'var(--ink)' } : groundRamp(light, h)
          const spoken =
            h === null ? 'working out' : light === 'hours' ? `${formatHours(h)} hours` : `${formatHours(h)} moles of light a square metre a day`
          return (
            <button
              key={bed.id}
              type="button"
              className={`bed${p.round ? ' round' : ''}`}
              aria-label={`Bed ${bed.id}, ${monthName(month)}, ${spoken}`}
              aria-pressed={selected === bed.id}
              onClick={() => onSelect(bed.id)}
              style={{
                left: pct(p.x - p.w / 2, MAP_W),
                top: pct(p.y - p.h / 2, MAP_H),
                width: pct(p.w, MAP_W),
                height: pct(p.h, MAP_H),
                background: fill,
                color: ink,
              }}
            >
              <span className="bed-id">{bed.id}</span>
              <span className="bed-hours">{h === null ? '…' : formatHours(h)}</span>
            </button>
          )
        })}
        {/* Page-up is the v axis, bearing 43 degrees; north is 43 degrees anticlockwise of it. */}
        <span className="north" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="22" height="22" style={{ transform: 'rotate(-43deg)' }}>
            <path d="M12 3l5 14-5-3-5 3 5-14Z" fill="currentColor" />
          </svg>
          N
        </span>
      </div>
    </div>
  )
}
