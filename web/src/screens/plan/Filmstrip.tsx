import { MonthStrip } from '../../components/MonthStrip'
import { ramp } from '../../sun/ramp'
import type { Focus } from './focus'
import { formatHours, monthName } from './month'

/** The eight months for one bed, coloured by its sun. Plays through the season. */
export function Filmstrip(props: { focus: Focus; bed: string; month: number; onMonth: (m: number) => void }) {
  const { focus, bed, month, onMonth } = props
  return (
    <section className="card pad" aria-label="Months">
      <MonthStrip
        month={month}
        onMonth={onMonth}
        playable
        cell={m => {
          const h = focus.hours(bed, m)
          return { swatch: ramp(h).fill, value: `${formatHours(h)} h`, label: `${monthName(m)}, bed ${bed} ${formatHours(h)} hours` }
        }}
      />
    </section>
  )
}
