import type { Bed } from '../../data/types'
import { ramp } from '../../sun/ramp'
import { MONTHS, formatHours, monthName } from './month'

export function HeatGrid(props: {
  beds: Bed[]
  hours: (bed: string, month: number) => number
  bed: string
  month: number
  onSelect: (bed: string, month: number) => void
}) {
  const { beds, hours, bed, month, onSelect } = props
  return (
    <div className="heatgrid-scroll">
      <table className="heatgrid">
        <caption className="visually-hidden">Direct sun, hours a day, by bed and month</caption>
        <thead>
          <tr>
            <th scope="col">Bed</th>
            {MONTHS.map(m => (
              <th key={m} scope="col" className={m === month ? 'current' : undefined}>
                <abbr title={monthName(m)}>{monthName(m, 'short')}</abbr>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {beds.map(b => (
            <tr key={b.id} className={b.id === bed ? 'current' : undefined}>
              <th scope="row">{b.id}</th>
              {MONTHS.map(m => {
                const h = hours(b.id, m)
                const { fill, ink } = ramp(h)
                const on = b.id === bed && m === month
                return (
                  <td key={m}>
                    <button
                      type="button"
                      className="heat"
                      aria-label={`Bed ${b.id}, ${monthName(m)}, ${formatHours(h)} hours`}
                      aria-pressed={on}
                      style={{ background: fill, color: ink }}
                      onClick={() => onSelect(b.id, m)}
                    >
                      {formatHours(h)}
                    </button>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
