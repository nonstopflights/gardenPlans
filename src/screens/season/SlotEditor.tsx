import { useId, useRef, useState, type KeyboardEvent } from 'react'
import type { Season, Slot } from '../../data/types'
import { isBlank } from '../../data/validate'

const isResting = (slot: Slot | undefined): boolean => !!slot && 'resting' in slot && slot.resting === true
const cropOf = (slot: Slot | undefined): string => (slot && 'crop' in slot ? slot.crop : '')

/** Builds a slot, leaving out an empty note. */
function makeSlot(resting: boolean, crop: string, note: string): Slot {
  const n = note.trim() === '' ? {} : { note }
  return resting ? { resting: true, ...n } : { crop, ...n }
}

function commitOnEnter(e: KeyboardEvent<HTMLInputElement>) {
  if (e.key === 'Enter') {
    e.preventDefault()
    e.currentTarget.blur()
  }
}

/**
 * One season cell: crop text, “Empty this season” and a note. Text commits on blur or Enter, so a typed
 * word is one edit (and one undo step), not one per keystroke.
 */
export function SlotEditor(props: {
  bed: string
  season: Season
  slot: Slot | undefined
  disabled: boolean
  onChange: (slot: Slot) => void
}) {
  const { bed, season, slot, disabled, onChange } = props
  const resting = isResting(slot)
  const crop = cropOf(slot)
  const note = slot?.note ?? ''

  // Drafts follow the stored slot whenever it changes (an edit, undo, a reload).
  const [seen, setSeen] = useState(slot)
  const [cropDraft, setCropDraft] = useState(crop)
  const [noteDraft, setNoteDraft] = useState(note)
  // The crop a resting cell goes back to when “Empty this season” is unticked.
  const lastCrop = useRef(slot && 'crop' in slot ? slot : { crop })
  if (seen !== slot) {
    setSeen(slot)
    setCropDraft(crop)
    setNoteDraft(note)
    if (slot && 'crop' in slot) lastCrop.current = slot
  }

  const cropField = useRef<HTMLInputElement>(null)
  const errorId = useId()
  const invalid = !resting && isBlank(cropDraft)
  const name = `${bed} ${season}`

  function commitCrop() {
    if (resting || cropDraft === crop) return
    lastCrop.current = { crop: cropDraft }
    onChange(makeSlot(false, cropDraft, note))
  }

  function commitNote() {
    if (noteDraft === note) return
    const next = makeSlot(resting, crop, noteDraft)
    onChange(slot && 'crop' in slot && slot.entries ? { ...next, entries: slot.entries } : next)
  }

  function toggleResting(on: boolean) {
    if (on) {
      onChange(makeSlot(true, '', noteDraft))
    } else {
      const next = makeSlot(false, lastCrop.current.crop, noteDraft)
      onChange(lastCrop.current.entries ? { ...next, entries: lastCrop.current.entries } : next)
      requestAnimationFrame(() => cropField.current?.focus())
    }
  }

  return (
    <div className={`slot${resting ? ' resting' : ''}${invalid ? ' invalid' : ''}`}>
      <input
        ref={cropField}
        id={`slot-${bed}-${season}-crop`}
        className="input slot-crop"
        type="text"
        aria-label={`${name} crop`}
        placeholder={resting ? 'Empty this season' : 'Crop'}
        value={resting ? '' : cropDraft}
        disabled={disabled || resting}
        aria-invalid={invalid ? 'true' : undefined}
        aria-describedby={invalid ? errorId : undefined}
        onChange={e => setCropDraft(e.target.value)}
        onBlur={commitCrop}
        onKeyDown={commitOnEnter}
      />
      {invalid && (
        <p id={errorId} className="field-error">
          Give a crop or tick “Empty this season”
        </p>
      )}
      <div className="slot-row">
        <label className="check">
          <input
            type="checkbox"
            aria-label={`${name} empty this season`}
            checked={resting}
            disabled={disabled}
            onChange={e => toggleResting(e.target.checked)}
          />
          <span aria-hidden="true">Empty this season</span>
        </label>
        <input
          className="input slot-note"
          type="text"
          aria-label={`${name} note`}
          placeholder="Note"
          value={noteDraft}
          disabled={disabled}
          onChange={e => setNoteDraft(e.target.value)}
          onBlur={commitNote}
          onKeyDown={commitOnEnter}
        />
      </div>
    </div>
  )
}
