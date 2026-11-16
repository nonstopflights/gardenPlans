import { useEffect } from 'react'
import { useSearchParams } from 'react-router'
import { SEASONS, type Planting, type Season as SeasonName, type Slot } from '../data/types'
import { PLAN_YEAR } from '../store/garden'
import { useGarden, useGardenStore } from '../store/useGarden'
import { useCanEdit } from '../shell/Shell'
import { ramp } from '../sun/ramp'
import { formatHours } from './plan/month'
import { SlotEditor } from './season/SlotEditor'

const TITLE: Record<SeasonName, string> = { spring: 'Spring', summer: 'Summer', fall: 'Fall' }

function withSlot(plan: Planting, bed: string, season: SeasonName, slot: Slot): Planting {
  return { ...plan, beds: plan.beds.map(b => (b.id === bed ? { ...b, [season]: slot } : b)) }
}

/** The 2027 plan as bed by spring, summer and fall. Focus comes from ?bed=&season=. */
export function Season() {
  const store = useGardenStore()
  const data = useGarden(s => s.static)
  const planting = useGarden(s => s.planting)
  const canEdit = useCanEdit()
  const [params] = useSearchParams()
  const focusBed = params.get('bed')
  const focusSeason = params.get('season')
  const ready = data !== null && planting !== null

  useEffect(() => {
    if (!ready || !focusBed || !focusSeason) return
    const el = document.getElementById(`slot-${focusBed}-${focusSeason}-crop`)
    if (el instanceof HTMLInputElement) {
      el.scrollIntoView?.({ block: 'center' })
      el.focus()
    }
  }, [ready, focusBed, focusSeason])

  if (!data || !planting) return <p className="muted">Loading the garden…</p>

  return (
    <section className="card pad season" aria-label="Season plan">
      <div className="card-head">
        <h2>{PLAN_YEAR} plan</h2>
        <p className="muted small">Changes save on their own. Mark a bed Resting to leave it empty.</p>
      </div>
      <table className="season-table">
        <caption className="visually-hidden">Season plan {PLAN_YEAR}</caption>
        <thead>
          <tr>
            <th scope="col">Bed</th>
            {SEASONS.map(s => (
              <th scope="col" key={s}>
                {TITLE[s]}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.beds.map(bed => {
            const plan = planting.beds.find(b => b.id === bed.id)
            const june = data.monthly[bed.id]?.['6'] ?? 0
            return (
              <tr key={bed.id} className={bed.id === focusBed ? 'current' : undefined}>
                <th scope="row">
                  <span className="bed-chip" style={{ background: ramp(june).fill, color: ramp(june).ink }}>
                    {bed.id}
                  </span>
                  <span className="season-meta">
                    {plan?.height ?? 'no plan'} · {formatHours(june)} h in June
                  </span>
                </th>
                {SEASONS.map(season => (
                  <td key={season} data-season={TITLE[season]}>
                    <SlotEditor
                      bed={bed.id}
                      season={season}
                      slot={plan?.[season]}
                      disabled={!canEdit || !plan}
                      onChange={slot => store.editPlanting(p => withSlot(p, bed.id, season, slot))}
                    />
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </section>
  )
}
