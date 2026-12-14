import { progress } from '../data/activity'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Photo, Plant, Seed } from '../data/types'
import { useGarden } from '../store/useGarden'
import {
  choosePhoto,
  lastNote,
  photoUrl,
  photosOf,
  pickPhoto,
  seedForPlant,
  shortDate,

  usePhotoChoices,
  type Stage,
} from './photos'

const NO_PHOTOS: Photo[] = []

/** The photo library, picks and the seed list, from the store. */
function useLibrary() {
  const photos = useGarden(s => s.static?.photos ?? NO_PHOTOS)
  const choices = usePhotoChoices()
  return { photos, choices }
}

/** The photo shown for a seed (picked or automatic), or undefined when the library has none. */
export function useSeedPhoto(seedId: string | undefined) {
  const { photos, choices } = useLibrary()
  return useMemo(
    () => (seedId ? pickPhoto(seedId, photos, choices) : { photo: undefined, picked: false }),
    [seedId, photos, choices],
  )
}

const STAGES: Stage[] = ['Planned', 'Sown', 'Sprouted']

function StageBar({ stage }: { stage: Stage }) {
  if (stage === 'Failed') return <p className="pc-failed">The tray cells did not come up</p>
  const n = STAGES.indexOf(stage)
  return (
    <div className="stage-bar" role="img" aria-label={`Stage ${n + 1} of ${STAGES.length}: ${stage}`}>
      {STAGES.map((s, i) => (
        <span key={s} className={i <= n ? 'on' : undefined} />
      ))}
    </div>
  )
}

export function StageChip({ stage, since }: { stage: Stage; since?: string }) {
  return (
    <span className={`stage-chip stage-${stage.toLowerCase()}`}>
      {stage}
      {since ? ` · ${shortDate(since)}` : ''}
    </span>
  )
}

/** The card a thumbnail opens: big photo, stage, the last journal note and Change photo. */
export function PlantCard(props: { seed: Seed | undefined; plant?: Plant; title: string; onChangePhoto: () => void }) {
  const { seed, plant, title, onChangePhoto } = props
  const seedId = plant?.seed ?? seed?.id
  const { photo, picked } = useSeedPhoto(seedId)

  const journal = useGarden(s => s.static?.journal) ?? []
  const status = plant && progress(plant)
  const note = lastNote(plant, seedId, journal)
  return (
    <div className="plant-card">
      {photo ? (
        <img className="pc-photo" src={photoUrl(photo)} alt={title} />
      ) : (
        <div className="pc-photo pc-none">No photo yet</div>
      )}
      <div className="pc-title">
        <strong>{title}</strong>
        {status && <span className="stage-chip">{status.stage}</span>}
      </div>
      {status ? status.stage === 'In bed' ? <p>{status.summary}</p> : <StageBar stage={status.stage} /> : <p className="pc-muted">In the season plan, not in your plant list.</p>}
      <p className="pc-muted">{note ? `Last note: ${note.text} · ${shortDate(note.date)}` : 'No journal notes yet'}</p>
      {seedId && (
        <div className="pc-foot">
          <span>{!photo ? 'No photo in your library' : picked ? 'Your pick' : 'Picked automatically'}</span>
          <button type="button" className="link-button" onClick={onChangePhoto}>
            Change photo
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * A small photo that opens its plant card: on hover or focus with a mouse, on tap on a phone.
 * Seeds with no photo show a dashed circle.
 */
export function PhotoThumb(props: { seed: Seed | undefined; plant?: Plant; title: string; size?: number; shape?: 'round' | 'square' }) {
  const { seed, plant, title, size = 40, shape = 'round' } = props
  const seedId = plant?.seed ?? seed?.id
  const { photo, picked } = useSeedPhoto(seedId)
  const [open, setOpen] = useState(false)
  const [picking, setPicking] = useState(false)
  const root = useRef<HTMLSpanElement>(null)
  const cardId = useId()

  useEffect(() => {
    if (!open) return
    function away(e: PointerEvent) {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false)
    }
    function esc(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  const style = { width: size, height: size }
  return (
    <span className={`photo-thumb${open ? ' open' : ''}`} ref={root}>
      <button
        type="button"
        className={`pt-button ${shape}`}
        style={style}
        aria-label={`${title}: show photo and details`}
        aria-expanded={open}
        aria-controls={cardId}
        title={picked ? `${title} (your photo)` : title}
        onClick={() => setOpen(o => !o)}
      >
        {photo ? <img src={photoUrl(photo)} alt="" loading="lazy" /> : <span className="pt-none" aria-hidden="true" />}
      </button>
      <span className="pt-pop" id={cardId}>
        <PlantCard
          seed={seed}
          plant={plant}
          title={title}
          onChangePhoto={() => {
            setOpen(false)
            setPicking(true)
          }}
        />
      </span>
      {picking && seedId && <PhotoPicker seedId={seedId} title={title} onClose={() => setPicking(false)} />}
    </span>
  )
}

/** Pick which library photo a seed shows, or go back to the automatic one. */
export function PhotoPicker(props: { seedId: string; title: string; onClose: () => void }) {
  const { seedId, title, onClose } = props
  const { photos, choices } = useLibrary()
  const current = pickPhoto(seedId, photos, choices)
  const own = photosOf(seedId, photos)
  const [selected, setSelected] = useState<string | undefined>(current.photo?.id)
  const [all, setAll] = useState(own.length === 0)
  const [query, setQuery] = useState('')
  const headingId = useId()
  const dialog = useRef<HTMLDivElement>(null)

  useEffect(() => {
    dialog.current?.focus()
    function esc(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [onClose])

  const q = query.trim().toLowerCase()
  const others = photos.filter(p => p.seed !== seedId && (q === '' || `${p.file} ${p.seed ?? ''}`.toLowerCase().includes(q)))

  function tile(p: Photo, label: string) {
    const on = p.id === selected
    return (
      <button key={p.id} type="button" className={`pp-tile${on ? ' on' : ''}`} aria-pressed={on} onClick={() => setSelected(p.id)}>
        <img src={photoUrl(p)} alt="" loading="lazy" />
        <span className="pp-label">{label}</span>
      </button>
    )
  }

  return createPortal(
    <div className="pp-backdrop" onPointerDown={e => e.target === e.currentTarget && onClose()}>
      <div className="pp-dialog card" role="dialog" aria-modal="true" aria-labelledby={headingId} tabIndex={-1} ref={dialog}>
        <div className="pp-head">
          <div>
            <h2 id={headingId}>Photo for {title}</h2>
            <p className="muted small">It shows wherever this plant appears.</p>
          </div>
          <button type="button" className="button" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>
        <h3 className="pp-section">From your photo library · {own.length}</h3>
        {own.length === 0 ? (
          <p className="muted small">Your library has no photo of this seed yet.</p>
        ) : (
          <div className="pp-grid">
            {own.map((p, i) => tile(p, i === 0 && !current.picked ? `Automatic · ${shortDate(p.takenOn)}` : shortDate(p.takenOn)))}
          </div>
        )}
        {all ? (
          <>
            <label className="field pp-search">
              <span className="visually-hidden">Search all photos</span>
              <input type="search" placeholder="Search all photos" value={query} onChange={e => setQuery(e.target.value)} />
            </label>
            <div className="pp-grid">{others.slice(0, 40).map(p => tile(p, p.seed ?? p.file))}</div>
          </>
        ) : (
          <button type="button" className="link-button" onClick={() => setAll(true)}>
            Pick from all {photos.length} photos instead
          </button>
        )}
        <div className="pp-actions">
          {current.picked && (
            <button
              type="button"
              className="button"
              onClick={() => {
                choosePhoto(seedId, null)
                onClose()
              }}
            >
              Go back to automatic
            </button>
          )}
          <span className="pp-spacer" />
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="button primary"
            disabled={!selected}
            onClick={() => {
              if (selected) choosePhoto(seedId, selected === own[0]?.id && !current.picked ? null : selected)
              onClose()
            }}
          >
            Use this photo
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

/** The editor's photo strip: a wide photo, whose choice it is, and Change photo (works without hover). */
export function PlantPhotoHeader({ plant, title }: { plant: Plant; title: string }) {
  const seeds = useGarden(s => s.seeds) ?? []
  const seedId = plant.seed ?? seedForPlant(plant, seeds)?.id
  const { photo, picked } = useSeedPhoto(seedId)
  const [picking, setPicking] = useState(false)
  return (
    <div className="editor-photo">
      {photo ? <img src={photoUrl(photo)} alt={title} /> : <div className="editor-photo-none">No photo yet</div>}
      <div className="editor-photo-foot">
        <span className="muted small">
          {!seedId ? 'Not linked to a seed packet' : !photo ? 'No photo in your library' : picked ? 'Your pick' : 'Picked automatically'}
        </span>
        {seedId && (
          <button type="button" className="button small" onClick={() => setPicking(true)}>
            Change photo
          </button>
        )}
      </div>
      {picking && seedId && <PhotoPicker seedId={seedId} title={title} onClose={() => setPicking(false)} />}
    </div>
  )
}
