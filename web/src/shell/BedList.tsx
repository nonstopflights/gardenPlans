import { Link, useLocation, useSearchParams } from 'react-router'
import { useGarden } from '../store/useGarden'
import { ramp } from '../sun/ramp'
import { defaultMonth, formatHours, monthName, parseMonth } from '../screens/plan/month'

/** The sidebar's bed list: each bed links to Plan and sun with it selected, showing the month's sun. */
export function BedList({ month: rawMonth }: { month: string | null }) {
  const data = useGarden(s => s.static)
  const planting = useGarden(s => s.planting)
  const location = useLocation()
  const [params] = useSearchParams()
  if (!data) return null
  const onPlan = location.pathname === '/'
  const month = parseMonth(rawMonth, defaultMonth(new Date()))
  const selected = onPlan ? (params.get('bed') ?? data.beds[0]?.id) : null

  return (
    <nav aria-label="Beds" className="bedlist">
      <h2 className="eyebrow">Beds · {monthName(month)}</h2>
      <ul>
        {data.beds.map(bed => {
          const height = planting?.beds.find(b => b.id === bed.id)?.height
          const hours = data.monthly[bed.id]?.[String(month)] ?? 0
          const q = new URLSearchParams({ bed: bed.id, month: String(month) })
          return (
            <li key={bed.id}>
              <Link
                to={`/?${q}`}
                className="bedlist-item"
                aria-current={selected === bed.id ? 'true' : undefined}
                aria-label={`Bed ${bed.id}${height ? `, ${height}` : ''}, ${formatHours(hours)} hours`}
              >
                <span className="bed-chip" style={{ background: ramp(hours).fill, color: ramp(hours).ink }}>
                  {bed.id}
                </span>
                {height && <span className="muted">{height}</span>}
                <span className="hours">{formatHours(hours)} h</span>
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
