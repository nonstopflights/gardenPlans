import type { ReactNode } from 'react'
import { render } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { GardenProvider } from '../store/useGarden'
import type { GardenStore } from '../store/garden'

/** Shows the router location so tests can check URL state. */
export function Where() {
  const loc = useLocation()
  return <output data-testid="where">{loc.pathname + loc.search}</output>
}

export function whereNow(): string {
  return document.querySelector('[data-testid="where"]')?.textContent ?? ''
}

/** Renders one screen at `route`, inside the store and a router, with a location probe. */
export function renderScreen(screen: ReactNode, opts: { store: GardenStore; route?: string; path?: string }) {
  const path = opts.path ?? '*'
  return render(
    <GardenProvider store={opts.store}>
      <MemoryRouter initialEntries={[opts.route ?? '/']}>
        <Routes>
          <Route path={path} element={screen} />
        </Routes>
        <Where />
      </MemoryRouter>
    </GardenProvider>,
  )
}
