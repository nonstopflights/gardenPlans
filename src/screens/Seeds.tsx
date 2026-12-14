import { Link, useSearchParams } from 'react-router'
import { useSeedPhoto } from '../photos/PlantPhoto'
import { photoUrl, seedForPlant } from '../photos/photos'
import { progress } from '../data/activity'
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import type { Height, Seed } from '../data/types'
import { useGarden, useGardenStore } from '../store/useGarden'
import { useCanEdit } from '../shell/Shell'
import { slugId } from './plants/plantId'
import { FAMILIES, findDuplicate, notesFor, parsePacket, type PacketFields } from './seeds/packet'
import { photoReading, photoToJpeg, readLink, readPhoto, ReadError } from './seeds/reader'
import { sunFit, type Sun } from './seeds/sunFit'

type Way = 'photo' | 'link' | 'text'
type Status = Seed['status']

const WAYS: { id: Way; name: string }[] = [
  { id: 'photo', name: 'Photo' },
  { id: 'link', name: 'Link' },
  { id: 'text', name: 'Type it' },
]

const STATUSES: { id: Status; name: string }[] = [
  { id: 'current', name: 'On hand' },
  { id: 'want', name: 'Want' },
  { id: 'past', name: 'Used up' },
]

const HEIGHTS: Height[] = ['tall', 'medium', 'short']
const SUNS: { id: Sun; name: string }[] = [
  { id: 'full', name: 'Full sun' },
  { id: 'part', name: 'Part sun' },
  { id: 'shade', name: 'Shade' },
]

interface Draft extends PacketFields {
  status: Status
}

/** Seed packets: read one from a photo, a shop link or typed words, check it, add it to the library. */
export function Seeds() {
  const seeds = useGarden((s) => s.seeds)
  const onServer = useGarden((s) => s.seedsOnServer)
  const loaded = useGarden((s) => s.static !== null)
  const canEdit = useCanEdit() && onServer
  const [draft, setDraft] = useState<Draft | null>(null)
  const [params] = useSearchParams()
  const [added, setAdded] = useState<string | null>(params.get('packet'))
  const [picked, pick] = useState<string | null>(params.get('packet'))
  const [intake, setIntake] = useState(false)
  const current = seeds.find((s) => s.id === picked)
  function select(id: string | null) {
    document.querySelector('.track-detail')?.scrollTo?.(0, 0)
    pick(id)
    setIntake(false)
    if (window.matchMedia?.('(max-width: 1100px)').matches) window.scrollTo(0, 0)
  }

  if (!loaded) return <p className="muted">Loading the garden…</p>

  return (
    <>
      {!onServer && (
        <p className="banner" role="status" aria-label="Seeds read-only">
          The seed library is read-only until the server has the seed tables. Apply{' '}
          <code>db/002_seeds_journal_photos.sql</code> to the database.
        </p>
      )}
      <div className={`plants-layout editing tracker packet-track${current || intake ? ' focused' : ''}`}>
        <Library
          seeds={seeds}
          canEdit={canEdit}
          highlight={added}
          picked={picked}
          select={select}
          add={() => {
            setIntake(true)
            pick(null)
          }}
        />
        <div className="track-detail">
          <button className="link-button track-back" onClick={() => select(null)}>
            ← Back to list
          </button>
          {current && !intake ? (
            <PacketDetail packet={current} close={() => select(null)} />
          ) : (
            <>
              <section className="card pad seeds-intake" aria-label="Add a packet">
                {draft ? (
                  <Review
                    draft={draft}
                    seeds={seeds}
                    canEdit={canEdit}
                    onChange={setDraft}
                    onCancel={() => setDraft(null)}
                    onAdded={(id) => {
                      setDraft(null)
                      setAdded(id)
                      select(id)
                    }}
                  />
                ) : (
                  <Intake
                    onRead={(fields) => {
                      setAdded(null)
                      setDraft({ ...fields, status: 'current' })
                    }}
                  />
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </>
  )
}

function Intake({ onRead }: { onRead: (f: PacketFields) => void }) {
  const [way, setWay] = useState<Way>('photo')
  const [photoOn, setPhotoOn] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [link, setLink] = useState('')
  const [text, setText] = useState('')
  const file = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let live = true
    void photoReading().then((on) => {
      if (!live) return
      setPhotoOn(on)
      if (!on) setWay((w) => (w === 'photo' ? 'link' : w))
    })
    return () => {
      live = false
    }
  }, [])

  async function run(read: () => Promise<PacketFields>) {
    setBusy(true)
    setError(null)
    try {
      onRead(await read())
    } catch (e) {
      setError(e instanceof ReadError ? e.message : 'That could not be read. Try typing the packet instead.')
    } finally {
      setBusy(false)
    }
  }

  function onPhoto(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]
    e.target.value = ''
    if (!f) return
    void run(async () => {
      const { image, mediaType } = await photoToJpeg(f)
      return readPhoto(image, mediaType)
    })
  }

  function onLink(e: FormEvent) {
    e.preventDefault()
    if (link.trim() === '') return
    void run(() => readLink(link.trim()))
  }

  function onText(e: FormEvent) {
    e.preventDefault()
    if (text.trim() === '') return
    onRead(parsePacket(text))
  }

  return (
    <div className="seeds-step">
      <div>
        <p className="eyebrow">Add a packet</p>
        <h2>What did you buy?</h2>
        <p className="muted">
          Read the packet in, check what it found, then it goes in the library with a hint of which beds suit it.
        </p>
      </div>
      <div className="segmented" role="group" aria-label="How to add">
        {WAYS.map((w) => (
          <button
            key={w.id}
            type="button"
            aria-pressed={way === w.id}
            disabled={w.id === 'photo' && photoOn === false}
            onClick={() => {
              setWay(w.id)
              setError(null)
            }}
          >
            {w.name}
          </button>
        ))}
      </div>
      {way === 'photo' && (
        <div className="seeds-photo">
          <input
            ref={file}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={onPhoto}
            aria-label="Packet photo"
          />
          <button
            type="button"
            className="seeds-drop"
            onClick={() => file.current?.click()}
            disabled={busy || photoOn !== true}
          >
            <PacketGlyph />
            <strong>{busy ? 'Reading the packet…' : 'Take or choose a photo'}</strong>
            <span className="muted">The front or back of the packet, flat and in good light.</span>
          </button>
        </div>
      )}
      {way === 'link' && (
        <form className="seeds-form" onSubmit={onLink}>
          <label className="field">
            Shop page
            <input
              type="url"
              inputMode="url"
              placeholder="https://www.rareseeds.com/…"
              value={link}
              onChange={(e) => setLink(e.target.value)}
            />
          </label>
          <button type="submit" className="button primary" disabled={busy || link.trim() === ''}>
            {busy ? 'Reading the page…' : 'Read the page'}
          </button>
        </form>
      )}
      {way === 'text' && (
        <form className="seeds-form" onSubmit={onText}>
          <label className="field">
            Packet words
            <textarea
              rows={6}
              placeholder={
                'Cherokee Purple Tomato\n80 days. Indeterminate.\nStart indoors 6-8 weeks before last frost.'
              }
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <button type="submit" className="button primary" disabled={text.trim() === ''}>
            Read the words
          </button>
        </form>
      )}
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

interface ReviewProps {
  draft: Draft
  seeds: Seed[]
  canEdit: boolean
  onChange: (d: Draft) => void
  onCancel: () => void
  onAdded: (id: string) => void
}

function Review({ draft, seeds, canEdit, onChange, onCancel, onAdded }: ReviewProps) {
  const store = useGardenStore()
  const monthly = useGarden((s) => s.static?.monthly)
  const planting = useGarden((s) => s.planting)
  const duplicate = findDuplicate(seeds, draft)
  const fit = monthly && planting ? sunFit(draft.height, draft.sun, monthly, planting) : null
  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch })
  const text = (key: 'source' | 'spacing' | 'depth' | 'startIndoors') => ({
    value: draft[key] ?? '',
    onChange: (e: ChangeEvent<HTMLInputElement>) => set({ [key]: e.target.value || undefined }),
  })
  const nameMissing = draft.name.trim() === ''

  function reuse(seed: Seed) {
    store.editSeeds((all) => all.map((s) => (s.id === seed.id ? { ...s, status: draft.status } : s)))
    onAdded(seed.id)
  }

  function add(e: FormEvent) {
    e.preventDefault()
    if (nameMissing || !canEdit) return
    const fields: PacketFields = { ...draft, name: draft.name.trim(), variety: draft.variety.trim() }
    const id = slugId(fields.name, fields.variety, new Set(seeds.map((s) => s.id)))
    const notes = notesFor(fields)
    const seed: Seed = { id, name: fields.name, variety: fields.variety, family: fields.family, status: draft.status }
    if (fields.height) seed.height = fields.height
    if (notes) seed.notes = notes
    store.editSeeds((all) => [...all, seed])
    onAdded(id)
  }

  return (
    <form className="seeds-step" onSubmit={add} aria-label="Check the packet">
      <div>
        <p className="eyebrow">Check the packet</p>
        <h2>{[draft.variety, draft.name].filter(Boolean).join(' ') || 'New seed'}</h2>
      </div>
      {duplicate && (
        <div className="banner seeds-dup" role="status" aria-label="Already in the library">
          <span>
            Already in the library as {[duplicate.name, duplicate.variety].filter(Boolean).join(' ')} (
            {statusName(duplicate.status)}).
          </span>
          {duplicate.status !== draft.status && (
            <button type="button" className="button" disabled={!canEdit} onClick={() => reuse(duplicate)}>
              Mark that one {statusName(draft.status).toLowerCase()}
            </button>
          )}
        </div>
      )}
      <div className="seeds-grid">
        <label className="field">
          Crop
          <input
            value={draft.name}
            onChange={(e) => set({ name: e.target.value })}
            aria-invalid={nameMissing ? 'true' : undefined}
          />
        </label>
        <label className="field">
          Variety
          <input value={draft.variety} onChange={(e) => set({ variety: e.target.value })} />
        </label>
        <label className="field">
          Family
          <select value={draft.family} onChange={(e) => set({ family: e.target.value })}>
            {FAMILIES.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Height
          <select
            value={draft.height ?? ''}
            onChange={(e) => set({ height: (e.target.value || undefined) as Height | undefined })}
          >
            <option value="">Not sure</option>
            {HEIGHTS.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Sun
          <select
            value={draft.sun ?? ''}
            onChange={(e) => set({ sun: (e.target.value || undefined) as Sun | undefined })}
          >
            <option value="">Full sun</option>
            {SUNS.filter((s) => s.id !== 'full').map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Days to maturity
          <input
            inputMode="numeric"
            value={draft.days ?? ''}
            onChange={(e) => {
              const n = Number(e.target.value.replace(/\D/g, ''))
              set({ days: n > 0 ? n : undefined })
            }}
          />
        </label>
        <label className="field">
          Seed company
          <input {...text('source')} />
        </label>
        <label className="field">
          Start indoors
          <input {...text('startIndoors')} placeholder="6-8 weeks before last frost" />
        </label>
        <label className="field">
          Spacing
          <input {...text('spacing')} placeholder="18 in" />
        </label>
        <label className="field">
          Sow depth
          <input {...text('depth')} placeholder="1/4 in" />
        </label>
      </div>
      {fit && <SunHint need={fit.need} beds={fit.beds} height={draft.height} />}
      <fieldset className="seeds-status">
        <legend>In the library as</legend>
        {STATUSES.filter((s) => s.id !== 'past').map((s) => (
          <label key={s.id} className="check">
            <input type="radio" name="status" checked={draft.status === s.id} onChange={() => set({ status: s.id })} />
            {s.name}
          </label>
        ))}
      </fieldset>
      <div className="seeds-actions">
        <button type="submit" className="button primary" disabled={!canEdit || nameMissing}>
          Add to library
        </button>
        <button type="button" className="button" onClick={onCancel}>
          Start over
        </button>
      </div>
    </form>
  )
}

function SunHint({
  need,
  beds,
  height,
}: {
  need: number
  beds: { id: string; hours: number; fits: boolean }[]
  height?: Height
}) {
  const fits = beds.filter((b) => b.fits)
  return (
    <div className="seeds-sun" role="group" aria-label="Sun fit">
      <p>
        <strong>Wants {need} h of summer sun.</strong>{' '}
        {fits.length === 0
          ? `No ${height ?? ''} bed gets that much; the sunniest is ${beds[0]?.id ?? 'none'}.`.replace('  ', ' ')
          : `${fits.length} of ${beds.length} ${height ? `${height} ` : ''}beds get enough.`}
      </p>
      <ul className="seeds-beds">
        {beds.map((b) => (
          <li key={b.id} data-fits={b.fits}>
            <span>{b.id}</span>
            <span className="seeds-hours">{b.hours.toFixed(1)} h</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function statusName(s: Status): string {
  return STATUSES.find((x) => x.id === s)?.name ?? s
}

function PacketImage({ packet }: { packet: Seed }) {
  const { photo } = useSeedPhoto(packet.id)
  return photo ? <img src={photoUrl(photo)} alt="" loading="lazy" /> : <PacketGlyph />
}
function PacketDetail({ packet, close }: { packet: Seed; close: () => void }) {
  const plants = useGarden((s) => s.plants)
  const seeds = useGarden((s) => s.seeds)
  const year = useGarden((s) => s.planting?.year)
  const canPlan = useCanEdit()
  const related = plants.filter((p) => (p.seed ?? seedForPlant(p, seeds)?.id) === packet.id)
  return (
    <section className="card pad track-card">
      <div className="packet-cover">
        <PacketImage packet={packet} />
      </div>
      <div className="track-line">
        <span className="eyebrow">{packet.name}</span>
        <span className="stage-chip">{statusName(packet.status)}</span>
      </div>
      <h2>{packet.variety || packet.name}</h2>
      {packet.notes && <p className="muted">{packet.notes}</p>}
      <h3>{year} plantings</h3>
      {related.length === 0 && <p className="muted">No plantings yet.</p>}
      {related.map((p) => (
        <Link className="packet-run" key={p.id} to={'/plants?plant=' + encodeURIComponent(p.id)}>
          Bed {p.bed} · {p.season} · {progress(p).stage}
          <small>{p.activity?.find((a) => a.sown)?.date ?? p.id}</small>
        </Link>
      ))}
      {canPlan && (
        <Link className="button primary" to={'/plants?new=' + encodeURIComponent(packet.id)}>
          Plan a planting
        </Link>
      )}
      <button className="link-button" onClick={close}>
        Close packet
      </button>
    </section>
  )
}

function Library({
  seeds,
  canEdit,
  highlight,
  picked,
  select,
  add,
}: {
  seeds: Seed[]
  canEdit: boolean
  highlight: string | null
  picked: string | null
  select: (id: string | null) => void
  add: () => void
}) {
  const plants = useGarden((s) => s.plants)
  const beds = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const p of plants) {
      const id = p.seed ?? seedForPlant(p, seeds)?.id
      if (id) map.set(id, [...(map.get(id) ?? []), 'Bed ' + p.bed])
    }
    return map
  }, [plants, seeds])
  const [family, setFamily] = useState('')
  const store = useGardenStore()
  const [query, setQuery] = useState('')
  const [show, setShow] = useState<Status | 'all'>('all')
  const counts = useMemo(
    () => Object.fromEntries(STATUSES.map((s) => [s.id, seeds.filter((x) => x.status === s.id).length])),
    [seeds],
  )
  const q = query.trim().toLowerCase()
  const list = seeds
    .filter((s) => !family || s.family === family)
    .filter((s) =>
      q === '' ? show === 'all' || s.status === show : `${s.name} ${s.variety} ${s.family}`.toLowerCase().includes(q),
    )
    .sort((a, b) => a.name.localeCompare(b.name) || a.variety.localeCompare(b.variety))
  const fresh = useRef<HTMLLIElement>(null)

  useEffect(() => {
    if (highlight) {
      setShow('all')
      setFamily('')
      setQuery('')
    }
  }, [highlight])

  useEffect(() => {
    fresh.current?.scrollIntoView?.({ block: 'nearest' })
  }, [highlight, show])

  const move = (id: string, status: Status) =>
    store.editSeeds((all) => all.map((s) => (s.id === id ? { ...s, status } : s)))

  return (
    <section className="card seeds-library" aria-label="Seed library">
      <div className="seeds-library-head">
        <h2>Seed library</h2>
        <button className="button primary" onClick={add}>
          Add packet
        </button>
        <input
          className="input"
          type="search"
          placeholder="Find a seed"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Find a seed"
        />
        <select className="input" value={family} onChange={(e) => setFamily(e.target.value)} aria-label="Seed family">
          <option value="">All families</option>
          {[...new Set(seeds.map((s) => s.family).filter(Boolean))].sort().map((f) => (
            <option value={f} key={f}>
              {titleCase(f)}
            </option>
          ))}
        </select>
        <div className="segmented" role="group" aria-label="Show">
          <button
            aria-pressed={!q && show === 'all'}
            onClick={() => {
              setShow('all')
              setQuery('')
            }}
          >
            All <span className="seeds-count">{seeds.length}</span>
          </button>
          {STATUSES.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={q === '' && show === s.id}
              onClick={() => {
                setShow(s.id)
                setQuery('')
              }}
            >
              {s.name} <span className="seeds-count">{counts[s.id]}</span>
            </button>
          ))}
        </div>
      </div>
      {list.length === 0 ? (
        <p className="muted seeds-none">{q ? 'No seed matches that.' : 'Nothing here yet.'}</p>
      ) : (
        <ul className="seeds-list">
          {list.map((s) => (
            <li key={s.id} ref={s.id === highlight ? fresh : undefined} data-fresh={s.id === picked || undefined}>
              <button className="row-button packet-row" aria-pressed={picked === s.id} onClick={() => select(s.id)}>
                <span className="packet-thumb">
                  <PacketImage packet={s} />
                </span>
                <span className="seeds-name">
                  {s.variety || titleCase(s.name)}
                  <span className="muted">{s.variety ? s.name : s.family}</span>
                </span>
                <span className="packet-beds">{beds.get(s.id)?.join(', ') || 'Unplanned'}</span>
              </button>
              <select
                className="seeds-move"
                value={s.status}
                disabled={!canEdit}
                onChange={(e) => move(s.id, e.target.value as Status)}
                aria-label={`${s.variety || s.name} status`}
              >
                {STATUSES.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

const titleCase = (s: string) => s.replace(/^./, (c) => c.toUpperCase())

function PacketGlyph() {
  return (
    <svg
      viewBox="0 0 48 48"
      width="40"
      height="40"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 6h24l2 6v28a2 2 0 0 1-2 2H12a2 2 0 0 1-2-2V12l2-6Z" />
      <path d="M10 12h28" />
      <path d="M24 34c0-6 3-10 8-11-1 6-4 10-8 11Zm0 0c0-4-2-7-6-8 0 4 2 7 6 8Z" />
    </svg>
  )
}
