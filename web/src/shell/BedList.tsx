import { Link, useLocation, useSearchParams } from 'react-router'
import { useGarden } from '../store/useGarden'

/** The sidebar's bed list: each bed links to Plan and sun with it selected. */
export function BedList({ month }: { month: string | null }) {
  const data = useGarden(s => s.static)
  const planting = useGarden(s => s.planting)
  const location = useLocation()
  const [params] = useSearchParams()
  if (!data) return null
  const selected = location.pathname === '/' ? params.get('bed') : null

  return (
    <nav aria-label="Beds" className="bedlist">
      <h2 className="eyebrow">Beds</h2>
      <ul>
        {data.beds.map(bed => {
          const height = planting?.beds.find(b => b.id === bed.id)?.height
          const q = new URLSearchParams({ bed: bed.id })
          if (month) q.set('month', month)
          return (
            <li key={bed.id}>
              <Link
                to={`/?${q}`}
                className="bedlist-item"
                aria-current={selected === bed.id ? 'true' : undefined}
                aria-label={`Bed ${bed.id}${height ? `, ${height}` : ''}`}
              >
                <span className="bed-chip">{bed.id}</span>
                {height && <span className="muted">{height}</span>}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
