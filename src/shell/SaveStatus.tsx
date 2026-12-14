import type { SaveStatus } from '../store/garden'

export function statusText(status: SaveStatus): string {
  switch (status.kind) {
    case 'saved':
      return 'Saved'
    case 'saving':
      return 'Saving…'
    case 'invalid':
      return `Not saved: ${status.message}`
    case 'offline':
      return 'Offline (retrying)'
    case 'signed-out':
      return 'Signed out'
  }
}

/** The save status pill in the top bar. */
export function SaveStatusPill({ status }: { status: SaveStatus }) {
  return (
    <p className="pill" data-kind={status.kind} role="status" aria-label="Save status" title={statusText(status)}>
      {statusText(status)}
    </p>
  )
}
