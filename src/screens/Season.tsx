import { useEffect } from 'react'
import { useSearchParams } from 'react-router'
import { SEASONS, type Planting, type Season as SeasonName, type Slot } from '../data/types'
import { PLAN_YEAR } from '../store/garden'
import { useGarden, useGardenStore } from '../store/useGarden'
import { useCanEdit } from '../shell/Shell'
import { ramp } from '../sun/ramp'
import { formatHours } from './plan/month'
import { SlotEditor } from './season/SlotEditor'
import { PhotoThumb } from '../photos/PlantPhoto'
import { seedsInText } from '../photos/photos'
import type { Seed } from '../data/types'

const TITLE: Record<SeasonName, string> = { spring: 'Spring', summer: 'Summer', fall: 'Fall' }

function withSlot(plan: Planting, bed: string, season: SeasonName, slot: Slot): Planting {
  return { ...plan, beds: plan.beds.map(b => (b.id === bed ? { ...b, [season]: slot } : b)) }
}

/**
 * The seeds each season's crop text names. A slot that names none ("Tomatoes until frost")
 * carries on the previous season's crops for that bed; an empty bed shows nothing.
 */
function cropsBySeason(plan: Planting['beds'][number] | undefined, seeds: readonly Seed[]) {
  const out = {} as Record<SeasonName, Seed[]>
  let last: Seed[] = []
  for (const season of SEASONS) {
    const slot = plan?.[season]
    if (!slot || 'resting' in slot) {
      out[season] = []
      last = []
      continue
    }
    const found = seedsInText(slot.crop, seeds)
    out[season] = found.length > 0 ? found : last
    last = out[season]
  }
  return out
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
        <p className="muted small">Changes save on their own. Tick “Empty this season” to leave a bed unplanted. Hover or tap a photo for details.</p>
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
            const crops = cropsBySeason(plan, data.seeds)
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
                    {crops[season].length > 0 && (
                      <div className="slot-thumbs">
                        {crops[season].slice(0, 4).map(seed => (
                          <PhotoThumb key={seed.id} seed={seed} title={seed.variety ? `${seed.name} ${seed.variety}` : seed.name} size={36} shape="square" />
                        ))}
                      </div>
                    )}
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
