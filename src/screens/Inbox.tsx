import { useMemo, useSyncExternalStore } from 'react'
import { Link } from 'react-router'
import type { Plant, Seed } from '../data/types'
import { PhotoThumb } from '../photos/PlantPhoto'
import { seedForPlant } from '../photos/photos'
import { useGarden } from '../store/useGarden'
import { plantLabel } from './plan/plantLabel'

/**
 * Inbox: what the voice log heard. Confident updates save on their own and show under
 * "Recently saved" with Undo; anything unsure waits under "To check".
 *
 * The voice backend is not built yet, so the items are samples built from real plants.
 * Answering them only changes this page; nothing is written to the garden.
 */

type Answer = 'saved' | 'dismissed' | 'undone'
let answers: Record<string, Answer> = {}
const listeners = new Set<() => void>()
function answer(id: string, a: Answer | null) {
  const next = { ...answers }
  if (a) next[id] = a
  else delete next[id]
  answers = next
  listeners.forEach(l => l())
}
function useAnswers() {
  return useSyncExternalStore(
    l => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => answers,
  )
}

interface CheckItem {
  id: string
  heard: string
  when: string
  question: string
  /** Plants or seeds it might mean; one means "is it this?", several mean "which one?". */
  options: { key: string; label: string; plant?: Plant; seed?: Seed }[]
}

interface SavedItem {
  id: string
  heard: string
  when: string
  saved: string
  plant: Plant
  seed?: Seed
}

const label = (p: Plant) => plantLabel(p) || p.name

function buildSamples(plants: readonly Plant[], seeds: readonly Seed[]) {
  const withSeed = plants.map(p => ({ plant: p, seed: seedForPlant(p, seeds) })).filter(x => x.seed)
  const pick = (i: number) => withSeed[i % Math.max(withSeed.length, 1)]
  const check: CheckItem[] = []
  const saved: SavedItem[] = []
  if (withSeed.length === 0) return { check, saved }

  const a = pick(0)!
  check.push({
    id: 'c1',
    heard: `“Put two of the ${a.plant.name.toLowerCase()} in the back bed.”`,
    when: 'Today, 9:12 AM · Watch',
    question: `Planted ${label(a.plant)} in ${a.plant.bed}?`,
    options: [{ key: a.plant.id, label: label(a.plant), plant: a.plant, seed: a.seed }],
  })

  const b = pick(1)!
  const c = pick(2)!
  check.push({
    id: 'c2',
    heard: '“The ones in the left tray came up.”',
    when: 'Yesterday, 6:40 PM · iPhone',
    question: 'Which plant sprouted?',
    options: [b, c].map(x => ({ key: x.plant.id, label: label(x.plant), plant: x.plant, seed: x.seed })),
  })

  check.push({
    id: 'c3',
    heard: '“Something chewed the leaves by the fence.”',
    when: 'Yesterday, 6:31 PM · Watch',
    question: 'No plant named. Save it as a garden note?',
    options: [],
  })

  for (const [i, [x, what, when]] of ([
    [pick(3), 'Watered', 'Today, 9:10 AM'],
    [pick(4), 'Sprouted in the tray', 'Today, 7:55 AM'],
    [pick(5), 'Moved outside to harden off', 'Yesterday, 5:02 PM'],
  ] as const).entries()) {
    if (!x) continue
    saved.push({ id: `s${i}`, heard: `“${what} the ${x.plant.name.toLowerCase()}.”`, when, saved: what, plant: x.plant, seed: x.seed })
  }
  return { check, saved }
}

function useSamples() {
  const data = useGarden(s => s.static)
  const plants = useGarden(s => s.plants)
  return useMemo(() => buildSamples(plants, data?.seeds ?? []), [plants, data])
}

/** How many sample items still wait under "To check" (the tab badge). */
export function useInboxCount(): number {
  const { check } = useSamples()
  const got = useAnswers()
  return check.filter(c => !got[c.id]).length
}

export function Inbox() {
  const data = useGarden(s => s.static)
  const { check, saved } = useSamples()
  const got = useAnswers()
  if (!data) return <p className="muted">Loading the garden…</p>

  const open = check.filter(c => !got[c.id])
  const done = check.filter(c => got[c.id] === 'saved')

  return (
    <div className="inbox">
      <p className="inbox-sample" role="note">
        <strong>Sample items.</strong> Voice logging isn’t built yet, so these show how the Inbox will work. Nothing here
        changes your garden.
      </p>

      <section className="card pad" aria-labelledby="inbox-check">
        <div className="card-head">
          <h2 id="inbox-check">To check · {open.length}</h2>
          <p className="muted small">Things the garden heard but wasn’t sure about.</p>
        </div>
        {open.length === 0 ? (
          <p className="muted">All caught up.</p>
        ) : (
          <ul className="inbox-list">
            {open.map(item => (
              <li key={item.id} className="inbox-item">
                <div className="inbox-thumbs">
                  {item.options.length === 0 ? (
                    <span className="inbox-nothumb" aria-hidden="true">?</span>
                  ) : (
                    item.options.map(o => <PhotoThumb key={o.key} seed={o.seed} plant={o.plant} title={o.label} size={48} />)
                  )}
                </div>
                <div className="inbox-body">
                  <p className="inbox-q">{item.question}</p>
                  <p className="inbox-heard">
                    {item.heard} <span className="muted">· {item.when}</span>
                  </p>
                  <div className="inbox-actions">
                    {item.options.length > 1 ? (
                      item.options.map(o => (
                        <button key={o.key} type="button" className="button small" onClick={() => answer(item.id, 'saved')}>
                          {o.label}
                        </button>
                      ))
                    ) : (
                      <button type="button" className="button small primary" onClick={() => answer(item.id, 'saved')}>
                        {item.options.length === 0 ? 'Save note' : 'Yes, save'}
                      </button>
                    )}
                    <button type="button" className="button small" onClick={() => answer(item.id, 'dismissed')}>
                      Dismiss
                    </button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card pad" aria-labelledby="inbox-saved">
        <div className="card-head">
          <h2 id="inbox-saved">Recently saved</h2>
          <p className="muted small">Saved on their own because the garden was sure. Undo if it got one wrong.</p>
        </div>
        <ul className="inbox-list">
          {[
            ...done.map(item => ({ id: item.id, title: item.question.replace(/\?$/, ''), heard: item.heard, when: item.when, option: item.options[0] })),
            ...saved.map(s => ({ id: s.id, title: `${s.saved} · ${label(s.plant)}`, heard: s.heard, when: s.when, option: { key: s.plant.id, label: label(s.plant), plant: s.plant, seed: s.seed } })),
          ].map(row => {
            const undone = got[row.id] === 'undone'
            return (
              <li key={row.id} className={`inbox-item${undone ? ' undone' : ''}`}>
                <div className="inbox-thumbs">
                  {row.option ? (
                    <PhotoThumb seed={row.option.seed} plant={row.option.plant} title={row.option.label} size={40} />
                  ) : (
                    <span className="inbox-nothumb" aria-hidden="true">✎</span>
                  )}
                </div>
                <div className="inbox-body">
                  <p className="inbox-q">{undone ? <s>{row.title}</s> : row.title}</p>
                  <p className="inbox-heard">
                    {row.heard} <span className="muted">· {row.when}</span>
                  </p>
                </div>
                <button
                  type="button"
                  className="link-button"
                  onClick={() => answer(row.id, undone ? (row.id.startsWith('c') ? 'saved' : null) : 'undone')}
                >
                  {undone ? 'Redo' : 'Undo'}
                </button>
              </li>
            )
          })}
        </ul>
      </section>

      <p className="muted small">
        Say it on your iPhone or Watch: “Hey Siri, tell the garden…”. Coming with the voice backend. Plant details live on{' '}
        <Link to="/plants">Plants</Link>.
      </p>
    </div>
  )
}
