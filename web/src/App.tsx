import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router'
import type { GardenStore } from './store/garden'
import { GardenProvider, useGarden } from './store/useGarden'
import { Shell } from './shell/Shell'
import { SignIn } from './shell/SignIn'
import { createAuth } from './shell/auth'
import { PlanSun } from './screens/PlanSun'
import { Season } from './screens/Season'
import { Plants } from './screens/Plants'
import { Inbox } from './screens/Inbox'
import { Trays } from './screens/Trays'
import { Seeds } from './screens/Seeds'

// three.js is large; load the walkthrough only when it is opened.
const Walk = lazy(() => import('./screens/Walk').then(m => ({ default: m.Walk })))

type AuthState = 'checking' | 'in' | 'out'

export interface AppProps {
  store: GardenStore
  fetchFn?: typeof fetch
}

export default function App({ store, fetchFn = (...a) => fetch(...a) }: AppProps) {
  return (
    <GardenProvider store={store}>
      <Routed store={store} fetchFn={fetchFn} />
    </GardenProvider>
  )
}

function Routed({ store, fetchFn }: Required<AppProps>) {
  const auth = useMemo(() => createAuth(fetchFn), [fetchFn])
  const [state, setState] = useState<AuthState>('checking')
  const navigate = useNavigate()
  const location = useLocation()
  const loaded = useRef(false)
  const returnTo = useRef('/')
  const signedOut = useGarden(s => s.status.kind === 'signed-out')

  function toSignIn() {
    if (location.pathname !== '/signin') returnTo.current = location.pathname + location.search
    setState('out')
    navigate('/signin', { replace: true })
  }

  // Check the session once, then load the garden.
  useEffect(() => {
    let live = true
    auth.me().then(
      ok => {
        if (!live) return
        if (!ok) {
          toSignIn()
          return
        }
        setState('in')
        if (location.pathname === '/signin') navigate('/', { replace: true })
        if (!loaded.current) {
          loaded.current = true
          void store.load()
        }
      },
      () => {
        // The web server itself is down; the store shows the offline state.
        if (!live) return
        setState('in')
        if (!loaded.current) {
          loaded.current = true
          void store.load()
        }
      },
    )
    return () => {
      live = false
    }
    // Run once on start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // A 401 while working: go to sign-in. The store keeps its draft and saves it after.
  useEffect(() => {
    if (signedOut && state === 'in') toSignIn()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedOut])

  async function signedIn() {
    setState('in')
    navigate(returnTo.current, { replace: true })
    returnTo.current = '/'
    loaded.current = true
    await store.refresh()
    if (store.getState().status.kind === 'signed-out') toSignIn()
  }

  async function signOut() {
    await auth.logout()
    toSignIn()
    returnTo.current = '/'
  }

  return (
    <Routes>
      <Route path="/signin" element={<SignIn auth={auth} onSignedIn={signedIn} />} />
      <Route element={state === 'in' ? <Shell onSignOut={signOut} /> : <Loading />}>
        <Route index element={<PlanSun />} />
        <Route path="inbox" element={<Inbox />} />
        <Route path="season" element={<Season />} />
        <Route path="plants" element={<Plants />} />
        <Route path="seeds" element={<Seeds />} />
        <Route path="trays" element={<Trays />} />
        <Route
          path="walk"
          element={
            <Suspense fallback={<p className="muted">Loading the walkthrough…</p>}>
              <Walk />
            </Suspense>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

function Loading() {
  return (
    <main className="loading" aria-busy="true">
      <p>Loading the garden…</p>
    </main>
  )
}
