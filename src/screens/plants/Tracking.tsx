import { useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { NotebookPen } from 'lucide-react'
import { progress, validCounts } from '../../data/activity'
import type { Plant, Seed } from '../../data/types'
import { shortDate } from '../../photos/photos'
import { useGarden } from '../../store/useGarden'
import { today, germination } from '../trays/germination'

type Action = 'Log sowing' | 'Update germination' | 'Transplant' | 'Add note' | 'Confirm seeds ready'

export function Tracking({
  plant,
  seed,
  disabled,
  change,
  repeat,
}: {
  plant: Plant
  seed?: Seed
  disabled: boolean
  change: (p: Plant) => void
  repeat: () => void
}) {
  const [action, setAction] = useState<Action>()
  const [error, setError] = useState('')
  const log = plant.activity ?? []
  const { sown, up, failed, out, waiting, stage } = progress(plant)
  const trays = useGarden((s) => s.trays)
  const sources = seed
    ? trays.flatMap((tray) => {
        const counts = germination(tray.cells).find((c) => c.seed === seed.id)
        return counts && (!sown || counts.cells === sown) && counts.up >= out ? [{ tray, counts }] : []
      })
    : []
  const actions: Action[] = []
  if (!sown) actions.push(plant.seedsReady ? 'Log sowing' : 'Confirm seeds ready')
  if (waiting || (sown && !out)) actions.push('Update germination')
  if (up > out) actions.push('Transplant')

  function start(next?: Action) {
    setError('')
    setAction(next)
  }
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = new FormData(e.currentTarget)
    const date = String(fields.get('date'))
    const counts = { sown, up, failed, out }
    let text = 'Seeds ready'
    if (action === 'Log sowing') {
      counts.sown = Number(fields.get('sown'))
      text = 'Sowed ' + counts.sown + ' seeds'
    } else if (action === 'Update germination') {
      counts.up = Number(fields.get('up'))
      counts.failed = Number(fields.get('failed'))
      text = counts.up + ' sprouted, ' + counts.failed + ' failed'
    } else if (action === 'Transplant') {
      const moved = Number(fields.get('move'))
      counts.out += moved
      text = 'Moved ' + moved + ' to bed ' + plant.bed
    } else if (action === 'Add note') {
      text = String(fields.get('note')).trim()
      if (!text) return setError('Enter an observation.')
    }
    if (!validCounts(counts))
      return setError('Check the totals. Sprouted and failed together cannot exceed the number sown.')
    change({
      ...plant,
      seedsReady: plant.seedsReady || action === 'Confirm seeds ready',
      activity: [...log, { ...counts, date, text }],
    })
    start()
  }

  return (
    <div className="tracking">
      <div className="track-line">
        <span>
          Bed {plant.bed} · {plant.season}
          {plant.tray ? ' · Tray ' + plant.tray : ''}
        </span>
        <span className={'stage-chip stage-' + (stage === 'In bed' ? 'sprouted' : stage.toLowerCase())}>{stage}</span>
      </div>
      {sown > 0 && (
        <div className="track-counts">
          {Object.entries({ Sown: sown, Sprouted: up, Waiting: waiting, Failed: failed }).map(([label, n]) => (
            <div key={label}>
              <strong>{n}</strong>
              {label}
            </div>
          ))}
        </div>
      )}
      <div className="track-line">
        <h3>Activity</h3>
        <button className="link-button" disabled={disabled || !!action} onClick={() => start('Add note')}>
          <NotebookPen size={16} /> Add note
        </button>
      </div>
      {!log.length && (
        <span className="muted">{plant.seedsReady ? 'Ready to sow.' : 'Check that you have enough seeds.'}</span>
      )}
      {log
        .slice()
        .reverse()
        .map((a, j) => (
          <div className="track-event" key={j}>
            <time dateTime={a.date} title={a.date}>
              {shortDate(a.date)}
            </time>
            <span>{a.text}</span>
          </div>
        ))}
      {sources.length > 0 && !action && stage !== 'In bed' && (
        <details>
          <summary>Use counts from a tray</summary>
          <p className="muted small">
            Copy this variety’s current counts for one sowing. Later edits to the tray stay separate.
          </p>
          {sources.map(({ tray, counts }) => (
            <div key={tray.id} className="track-line">
              <Link to={'/trays?tray=' + encodeURIComponent(tray.id)}>
                {tray.name} · {tray.sown}
                <br />
                {counts.cells} cells · {counts.up} up · {counts.failed} failed
              </Link>
              <button
                className="button"
                disabled={disabled}
                onClick={() =>
                  change({
                    ...plant,
                    seed: seed?.id,
                    seedsReady: true,
                    activity: [
                      ...log,
                      {
                        date: today(),
                        sown: counts.cells,
                        up: counts.up,
                        failed: counts.failed,
                        out,
                        text: `${tray.name} (sown ${tray.sown}) · ${counts.up} sprouted, ${counts.failed} failed`,
                      },
                    ],
                  })
                }
              >
                Copy counts
              </button>
            </div>
          ))}
        </details>
      )}
      {action ? (
        <form className="track-log" onSubmit={save} aria-label={action}>
          <strong>{action}</strong>
          <label className="field">
            Date
            <input
              required
              type="date"
              name="date"
              min={log[log.length - 1]?.date}
              defaultValue={today()}
              max={today()}
            />
          </label>
          {action === 'Log sowing' && (
            <label className="field">
              Seeds sown
              <input required name="sown" type="number" min="1" max="99999" />
            </label>
          )}
          {action === 'Update germination' && (
            <>
              <label className="field">
                Total sprouted
                <input required name="up" type="number" min={out} max={sown} defaultValue={up} />
              </label>
              <label className="field">
                Total failed
                <input required name="failed" type="number" min="0" max={sown} defaultValue={failed} />
              </label>
            </>
          )}
          {action === 'Transplant' && (
            <label className="field">
              Plants moving to bed {plant.bed}
              <input required name="move" type="number" min="1" max={up - out} defaultValue={up - out} />
            </label>
          )}
          {action === 'Add note' && (
            <label className="field">
              Observation
              <textarea name="note" required />
            </label>
          )}
          {error && (
            <span role="alert" className="field-error">
              {error}
            </span>
          )}
          <div className="track-line">
            <button type="button" className="button" onClick={() => start()}>
              Cancel
            </button>
            <button className="button primary" disabled={disabled}>
              Save activity
            </button>
          </div>
        </form>
      ) : (
        <>
          {actions.map((a, j) => (
            <button key={a} className={j ? 'button' : 'button primary'} disabled={disabled} onClick={() => start(a)}>
              {a}
            </button>
          ))}
          <button className="button" disabled={disabled} onClick={repeat}>
            Plan another sowing
          </button>
        </>
      )}
      {seed && (
        <Link className="link-button" to={'/seeds?packet=' + encodeURIComponent(seed.id)}>
          View packet and other plantings
        </Link>
      )}
    </div>
  )
}
