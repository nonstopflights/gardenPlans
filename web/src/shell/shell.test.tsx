import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import App from '../App'
import { Shell } from './Shell'
import { SaveStatusPill } from './SaveStatus'
import { GardenProvider } from '../store/useGarden'
import { fakeStore } from '../test/store'
import { Where, whereNow } from '../test/render'
import type { SaveStatus } from '../store/garden'

type Handler = (url: string, init?: RequestInit) => Response

function authFetch(handler: Handler) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => handler(String(input), init)) as unknown as typeof fetch & ReturnType<typeof vi.fn>
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const signedIn: Handler = url => {
  if (url === '/auth/me') return json({ ok: true })
  if (url === '/auth/logout') return new Response(null, { status: 204 })
  return json({ error: 'Not found' }, 404)
}

function renderApp(store: ReturnType<typeof fakeStore>, fetchFn: typeof fetch, route = '/') {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <App store={store} fetchFn={fetchFn} />
      <Where />
    </MemoryRouter>,
  )
}

function renderShell(store: ReturnType<typeof fakeStore>, onSignOut = vi.fn()) {
  render(
    <GardenProvider store={store}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route element={<Shell onSignOut={onSignOut} />}>
            <Route path="/" element={<input aria-label="Probe text" />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </GardenProvider>,
  )
  return { onSignOut }
}

describe('Shell', () => {
  it('has the four screens in its navigation', () => {
    renderShell(fakeStore())
    const nav = screen.getByRole('navigation', { name: 'Screens' })
    for (const name of ['Plan and sun', 'Season', 'Plants', 'Walkthrough']) {
      expect(within(nav).getByRole('link', { name })).toBeTruthy()
    }
  })

  it('undoes with Cmd/Ctrl+Z and redoes with Shift, but not inside a text field', () => {
    const store = fakeStore()
    renderShell(store)
    fireEvent.keyDown(window, { key: 'z', metaKey: true })
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    expect(store.undo).toHaveBeenCalledTimes(2)
    fireEvent.keyDown(window, { key: 'Z', metaKey: true, shiftKey: true })
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true, shiftKey: true })
    expect(store.redo).toHaveBeenCalledTimes(2)

    const field = screen.getByLabelText('Probe text')
    field.focus()
    fireEvent.keyDown(field, { key: 'z', metaKey: true })
    fireEvent.keyDown(field, { key: 'z', metaKey: true, shiftKey: true })
    expect(store.undo).toHaveBeenCalledTimes(2)
    expect(store.redo).toHaveBeenCalledTimes(2)
  })

  it('shows the offline banner when the server is unreachable', () => {
    const store = fakeStore({ online: false, status: { kind: 'offline' } })
    renderShell(store)
    expect(screen.getByRole('status', { name: 'Server' }).textContent).toBe(
      "Can't reach the garden server — showing the saved files",
    )
    act(() => store.set({ online: true, status: { kind: 'saved' } }))
    expect(screen.queryByRole('status', { name: 'Server' })).toBeNull()
  })

  it('refreshes when the window gets focus', () => {
    const store = fakeStore()
    renderShell(store)
    fireEvent.focus(window)
    expect(store.refresh).toHaveBeenCalledTimes(1)
  })

  it('has Sign out in its menu', async () => {
    const user = userEvent.setup()
    const { onSignOut } = renderShell(fakeStore())
    await user.click(screen.getByRole('button', { name: 'Menu' }))
    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(onSignOut).toHaveBeenCalledTimes(1)
  })
})

describe('SaveStatusPill', () => {
  const cases: [SaveStatus, string][] = [
    [{ kind: 'saved' }, 'Saved'],
    [{ kind: 'saving' }, 'Saving…'],
    [{ kind: 'invalid', message: 'A4 summer: give a crop or mark it empty this season' }, 'Not saved: A4 summer: give a crop or mark it empty this season'],
    [{ kind: 'offline' }, 'Offline (retrying)'],
    [{ kind: 'signed-out' }, 'Signed out'],
  ]
  it.each(cases)('shows %j as "%s"', (status, text) => {
    render(<SaveStatusPill status={status} />)
    expect(screen.getByRole('status', { name: 'Save status' }).textContent).toBe(text)
  })
})

describe('App', () => {
  it('goes to sign-in when /auth/me answers 401', async () => {
    const store = fakeStore()
    const fetchFn = authFetch(() => json({ error: 'Sign in first' }, 401))
    renderApp(store, fetchFn)
    await waitFor(() => expect(whereNow()).toBe('/signin'))
    expect(screen.getByRole('heading', { name: 'Garden' })).toBeTruthy()
    expect(store.load).not.toHaveBeenCalled()
  })

  it('loads the garden when signed in', async () => {
    const store = fakeStore()
    renderApp(store, authFetch(signedIn))
    await waitFor(() => expect(store.load).toHaveBeenCalledTimes(1))
    expect(whereNow()).toBe('/')
    expect(screen.getByRole('link', { name: 'Plan and sun' })).toBeTruthy()
  })

  it('keeps focus on the passphrase and says why when it is wrong', async () => {
    const user = userEvent.setup()
    const fetchFn = authFetch(url =>
      url === '/auth/login' ? json({ error: "That passphrase didn't work" }, 401) : json({ error: 'Sign in first' }, 401),
    )
    renderApp(fakeStore(), fetchFn, '/signin')
    const field = await screen.findByLabelText('Passphrase')
    await user.type(field, 'nope')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect((await screen.findByRole('alert')).textContent).toBe("That passphrase didn't work")
    expect(document.activeElement).toBe(field)
    expect(field.getAttribute('aria-invalid')).toBe('true')
  })

  it('signs in, goes home and reloads the garden', async () => {
    const user = userEvent.setup()
    let ok = false
    const store = fakeStore()
    const fetchFn = authFetch((url, init) => {
      if (url === '/auth/login') {
        expect(JSON.parse(String(init?.body))).toEqual({ passphrase: 'open sesame' })
        ok = true
        return new Response(null, { status: 204 })
      }
      return ok ? json({ ok: true }) : json({ error: 'Sign in first' }, 401)
    })
    renderApp(store, fetchFn, '/signin')
    await user.type(await screen.findByLabelText('Passphrase'), 'open sesame')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(whereNow()).toBe('/'))
    expect(store.refresh).toHaveBeenCalled()
  })

  it('returns to sign-in when the store is signed out, keeping the draft', async () => {
    const store = fakeStore()
    renderApp(store, authFetch(signedIn))
    await waitFor(() => expect(store.load).toHaveBeenCalled())
    act(() => store.set({ status: { kind: 'signed-out' } }))
    await waitFor(() => expect(whereNow()).toBe('/signin'))
    // Nothing reloads the store here: its draft stays in memory for after sign-in.
    expect(store.load).toHaveBeenCalledTimes(1)
  })

  it('signs out with POST /auth/logout and shows sign-in', async () => {
    const user = userEvent.setup()
    const fetchFn = authFetch(signedIn)
    renderApp(fakeStore(), fetchFn)
    await user.click(await screen.findByRole('button', { name: 'Menu' }))
    await user.click(screen.getByRole('button', { name: 'Sign out' }))
    await waitFor(() => expect(whereNow()).toBe('/signin'))
    const logout = fetchFn.mock.calls.find(([u]) => String(u) === '/auth/logout')
    expect(logout?.[1]?.method).toBe('POST')
  })
})
