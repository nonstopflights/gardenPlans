import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { SEASONS, type Height, type Plant, type Season } from '../../data/types'
import { plantLabel } from '../plan/plantLabel'
import { PlantPhotoHeader } from '../../photos/PlantPhoto'

const HEIGHTS: Height[] = ['tall', 'medium', 'short']

/** A text field that keeps a draft and commits it on blur or Enter (one edit, one undo step). */
function TextField(props: {
  label: string
  value: string
  disabled: boolean
  errors?: string[]
  multiline?: boolean
  inputMode?: 'numeric'
  onCommit: (value: string) => void
}) {
  const { label, value, disabled, errors = [], multiline, inputMode, onCommit } = props
  const [seen, setSeen] = useState(value)
  const [draft, setDraft] = useState(value)
  if (seen !== value) {
    setSeen(value)
    setDraft(value)
  }
  const errorId = useId()
  const fieldId = useId()
  const commit = () => {
    if (draft !== value) onCommit(draft)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      e.currentTarget.blur()
    }
  }
  const shared = {
    id: fieldId,
    value: draft,
    disabled,
    'aria-invalid': errors.length > 0 ? ('true' as const) : undefined,
    'aria-describedby': errors.length > 0 ? errorId : undefined,
    onBlur: commit,
  }
  return (
    <div className="field">
      <label htmlFor={fieldId}>{label}</label>
      {multiline ? (
        <textarea {...shared} onChange={e => setDraft(e.target.value)} />
      ) : (
        <input
          type="text"
          inputMode={inputMode}
          {...shared}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
        />
      )}
      {errors.length > 0 && (
        <span id={errorId} className="field-error">
          {errors.join('. ')}
        </span>
      )}
    </div>
  )
}

function Select<T extends string>(props: {
  label: ReactNode
  name?: string
  value: T | ''
  options: readonly T[]
  disabled: boolean
  onChange: (value: T) => void
}) {
  return (
    <label className="field">
      {props.label}
      <select
        aria-label={props.name}
        value={props.value}
        disabled={props.disabled}
        onChange={e => props.onChange(e.target.value as T)}
      >
        {props.value === '' && <option value="">Choose…</option>}
        {props.options.map(o => (
          <option key={o} value={o}>
            {o[0]!.toUpperCase() + o.slice(1)}
          </option>
        ))}
      </select>
    </label>
  )
}

/** Turns tray text into a number, null for empty; anything else is left as it was. */
function parseTray(text: string, was: number | null): number | null {
  const t = text.trim()
  if (t === '') return null
  const n = Number(t)
  return Number.isInteger(n) ? n : was
}

/** What the editor needs for a plant that isn't saved yet: it is added or dropped as a whole. */
export interface NewPlant {
  /** Set after an Add with no name. */
  nameMissing: boolean
  onAdd: () => void
  onCancel: () => void
}

/**
 * Edits one plant. Text fields commit on blur or Enter; selects and the checkbox commit at once.
 * With `isNew`, nothing reaches the garden until Add, and the id is made from the name then.
 */
export function PlantEditor(props: {
  plant: Plant
  bedIds: string[]
  problems: string[]
  disabled: boolean
  onChange: (plant: Plant) => void
  onDuplicate: () => void
  onDelete: () => void
  isNew?: NewPlant
}) {
  const { plant, bedIds, problems, disabled, onChange, onDuplicate, onDelete, isNew } = props
  const label = plantLabel(plant)
  const set = (patch: Partial<Plant>) => onChange({ ...plant, ...patch })
  const root = useRef<HTMLElement>(null)

  // Bring the editor into view when a plant is opened (on a phone it sits under the list).
  useEffect(() => {
    root.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
  }, [plant.id])

  const mentions = (m: string) => m.includes(`id ${plant.id}`) || m.includes(`"${plant.id}"`)
  const idErrors = problems.filter(mentions)
  const nameErrors = isNew
    ? isNew.nameMissing && plant.name.trim() === ''
      ? ['Give the plant a name']
      : []
    : problems.filter(m => m === `A plant (${plant.id}) has no name`)
  const trayErrors = problems.filter(m => m === `${label}: tray must be 1 or more`)

  return (
    <section className="card pad plant-editor" aria-label="Plant editor" ref={root}>
      <div className="card-head">
        <h2>{isNew ? 'New plant' : label.trim() === '' ? 'Unnamed plant' : label}</h2>
      </div>
      {!isNew && <PlantPhotoHeader plant={plant} title={label.trim() || plant.id} />}
      <div className="plant-form">
        <TextField label="Name" value={plant.name} disabled={disabled} errors={nameErrors} onCommit={name => set({ name })} />
        <TextField label="Variety" value={plant.variety} disabled={disabled} onCommit={variety => set({ variety })} />
        {!isNew && (
          <TextField label="Id" value={plant.id} disabled={disabled} errors={idErrors} onCommit={id => set({ id: id.trim() })} />
        )}
        <TextField label="Family" value={plant.family} disabled={disabled} onCommit={family => set({ family: family.trim() })} />
        <Select
          label="Bed"
          name="Bed of this plant"
          value={plant.bed}
          options={bedIds}
          disabled={disabled}
          onChange={bed => set({ bed })}
        />
        <Select<Season>
          label="Season"
          value={plant.season}
          options={SEASONS}
          disabled={disabled}
          onChange={season => set({ season })}
        />
        <Select<Height>
          label="Height"
          value={plant.height ?? ''}
          options={HEIGHTS}
          disabled={disabled}
          onChange={height => set({ height })}
        />
        <TextField
          label="Tray"
          inputMode="numeric"
          value={plant.tray === null || plant.tray === undefined ? '' : String(plant.tray)}
          disabled={disabled}
          errors={trayErrors}
          onCommit={t => set({ tray: parseTray(t, plant.tray) })}
        />
        <label className="check wide">
          <input
            type="checkbox"
            checked={plant.seedsReady}
            disabled={disabled}
            onChange={e => set({ seedsReady: e.target.checked })}
          />
          Seeds ready
        </label>
        <div className="wide">
          <TextField
            label="Notes"
            multiline
            value={plant.notes ?? ''}
            disabled={disabled}
            onCommit={notes => {
              const { notes: _old, ...rest } = plant
              void _old
              onChange(notes.trim() === '' ? rest : { ...rest, notes })
            }}
          />
        </div>
      </div>
      {isNew ? (
        <div className="plant-actions">
          <button type="button" className="button" onClick={isNew.onCancel}>
            Cancel
          </button>
          <button type="button" className="button primary" disabled={disabled} onClick={isNew.onAdd}>
            Add to plants
          </button>
        </div>
      ) : (
        <div className="plant-actions">
          <button type="button" className="button" disabled={disabled} onClick={onDuplicate}>
            Duplicate
          </button>
          <button type="button" className="button danger-outline" disabled={disabled} onClick={onDelete}>
            Delete
          </button>
        </div>
      )}
    </section>
  )
}

/** The in-app confirm for Delete. */
export function ConfirmDelete(props: { label: string; onCancel: () => void; onConfirm: () => void }) {
  const titleId = useId()
  const cancel = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    cancel.current?.focus()
    function onKey(e: globalThis.KeyboardEvent) {
      if (e.key === 'Escape') props.onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [props])
  return (
    <div className="scrim">
      <div className="card pad dialog" role="alertdialog" aria-modal="true" aria-labelledby={titleId}>
        <h2 id={titleId}>Delete {props.label}?</h2>
        <p className="muted">You can undo this with Command-Z.</p>
        <div className="plant-actions">
          <button type="button" className="button" ref={cancel} onClick={props.onCancel}>
            Cancel
          </button>
          <button type="button" className="button danger" onClick={props.onConfirm}>
            Delete
          </button>
        </div>
      </div>
    </div>
  )
}
