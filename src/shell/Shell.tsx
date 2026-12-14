import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { useGarden, useGardenStore } from '../store/useGarden'
import { DemoDirector, START_DEMO } from '../demo/DemoDirector'
import { SaveStatusPill } from './SaveStatus'
import { SproutMark } from './SignIn'
import { useInboxCount } from '../screens/Inbox'

export const OFFLINE_BANNER = "Can't reach the garden server — showing the saved files"

const SCREENS: { to: string; name: string; icon: ReactNode }[] = [
  { to: '/inbox', name: 'Inbox', icon: <InboxIcon /> },
  { to: '/', name: 'Plan and sun', icon: <SunIcon /> },
  { to: '/season', name: 'Season', icon: <GridIcon /> },
  { to: '/plants', name: 'Plants', icon: <LeafIcon /> },
  { to: '/seeds', name: 'Seeds', icon: <PacketIcon /> },
  { to: '/trays', name: 'Trays', icon: <TrayIcon /> },
  { to: '/walk', name: 'Walkthrough', icon: <CubeIcon /> },
]

/** True when the garden can be edited: the server answers and the plan has loaded. */
export function useCanEdit(): boolean {
  return useGarden(s => s.online && s.planting !== null)
}

const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image'])

/** Text fields keep their own native undo. */
function isTextField(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  if (el.isContentEditable) return true
  if (el instanceof HTMLTextAreaElement) return true
  if (el instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(el.type)
  return false
}

export function Shell({ onSignOut }: { onSignOut: () => void }) {
  const store = useGardenStore()
  const status = useGarden(s => s.status)
  const online = useGarden(s => s.online)
  const location = useLocation()
  const inboxCount = useInboxCount()
  const title = SCREENS.find(s => s.to === location.pathname)?.name ?? 'Garden'

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== 'z') return
      if (isTextField(e.target) || isTextField(document.activeElement)) return
      e.preventDefault()
      if (e.shiftKey) store.redo()
      else store.undo()
    }
    function onFocus() {
      void store.refresh()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('focus', onFocus)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('focus', onFocus)
    }
  }, [store])

  return (
    <div className="app">
      <aside className="sidebar">
        <Link to="/" className="brand" aria-label="Garden home">
          <span className="brand-mark" aria-hidden="true">
            <SproutMark />
          </span>
          <span className="brand-text">
            <strong>Garden</strong>
            <small>2027 plan</small>
          </span>
        </Link>
        <nav aria-label="Screens" className="tabs">
          {SCREENS.map(s => (
            <NavLink
              key={s.to}
              to={s.to}
              end
              className="tab"
              aria-label={s.to === '/inbox' && inboxCount > 0 ? `${s.name}, ${inboxCount} to check` : s.name}
            >
              <span className="tab-icon" aria-hidden="true">
                {s.icon}
                {s.to === '/inbox' && inboxCount > 0 && <span className="tab-badge">{inboxCount}</span>}
              </span>
              <span className="tab-label">{s.name}</span>
              {s.to === '/inbox' && inboxCount > 0 && (
                <span className="tab-count" aria-hidden="true">
                  {inboxCount}
                </span>
              )}
            </NavLink>
          ))}
        </nav>
      </aside>
      <div className="main">
        <DemoDirector />
        <header className="topbar">
          <h1>{title}</h1>
          <SaveStatusPill status={status} />
          <Menu onSignOut={onSignOut} />
        </header>
        {!online && (
          <p className="banner" role="status" aria-label="Server">
            {OFFLINE_BANNER}
          </p>
        )}
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

function Menu({ onSignOut }: { onSignOut: () => void }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function close(e: Event) {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return
      if (e instanceof PointerEvent && root.current?.contains(e.target as Node)) return
      setOpen(false)
    }
    window.addEventListener('keydown', close)
    window.addEventListener('pointerdown', close)
    return () => {
      window.removeEventListener('keydown', close)
      window.removeEventListener('pointerdown', close)
    }
  }, [open])

  return (
    <div className="menu" ref={root}>
      <button
        type="button"
        className="icon-button"
        aria-label="Menu"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(o => !o)}
      >
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor">
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>
      {open && (
        <div className="menu-panel card" id={id}>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setOpen(false)
              window.dispatchEvent(new Event(START_DEMO))
            }}
          >
            Present demo
          </button>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              setOpen(false)
              onSignOut()
            }}
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  )
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  )
}

function InboxIcon() {
  return (
    <Icon>
      <path d="M4 13l2.5-7h11L20 13v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-5Z" />
      <path d="M4 13h4.5l1 2h5l1-2H20" />
    </Icon>
  )
}

function SunIcon() {
  return (
    <Icon>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </Icon>
  )
}

function GridIcon() {
  return (
    <Icon>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <path d="M3 10h18M9 4v16M15 4v16" />
    </Icon>
  )
}

function LeafIcon() {
  return (
    <Icon>
      <path d="M5 19c0-8 5-14 15-14 0 10-6 15-14 15" />
      <path d="M5 19l8-8" />
    </Icon>
  )
}

function PacketIcon() {
  return (
    <Icon>
      <path d="M6 3h12l1 3v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6l1-3Z" />
      <path d="M5 6h14" />
      <path d="M12 17c0-3 1.5-5 4-5.5-.5 3-2 5-4 5.5Zm0 0c0-2-1-3.5-3-4 0 2 1 3.5 3 4Z" />
    </Icon>
  )
}

function CubeIcon() {
  return (
    <Icon>
      <path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3Z" />
      <path d="M4 7.5l8 4.5 8-4.5M12 12v9" />
    </Icon>
  )
}

function TrayIcon() {
  return (
    <Icon>
      <rect x="3" y="5" width="18" height="14" rx="3" />
      <circle cx="8" cy="10" r="1.4" />
      <circle cx="12" cy="10" r="1.4" />
      <circle cx="16" cy="10" r="1.4" />
      <circle cx="8" cy="14.5" r="1.4" />
      <circle cx="12" cy="14.5" r="1.4" />
      <circle cx="16" cy="14.5" r="1.4" />
    </Icon>
  )
}
