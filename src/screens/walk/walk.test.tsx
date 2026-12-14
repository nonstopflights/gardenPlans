import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { GardenProvider } from '../../store/useGarden'
import { fakeStore } from '../../test/store'
import { Walk } from '../Walk'

const scene = vi.hoisted(() => ({
  opts: null as null | Record<string, (...a: unknown[]) => void>,
  walk: {
    setTime: vi.fn(),
    setView: vi.fn(),
    play: vi.fn(),
    stop: vi.fn(),
    renderStill: vi.fn(),
    stopStill: vi.fn(),
    step: vi.fn(),
    dispose: vi.fn(),
  },
}))

vi.mock('../../walk/scene', () => ({
  STILL_SAMPLES: 200,
  VIEW_NAMES: { overview: 'Overview', house: 'From the house', shed: 'From the shed', walk: 'Walk' },
  createWalk: (_c: unknown, _d: unknown, opts: Record<string, (...a: unknown[]) => void>) => {
    scene.opts = opts
    return scene.walk
  },
}))

function renderWalk() {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })))
  return render(
    <GardenProvider store={fakeStore()}>
      <MemoryRouter>
        <Walk />
      </MemoryRouter>
    </GardenProvider>,
  )
}

describe('Walkthrough', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    scene.opts = null
  })

  it('scrubs the month and the time, and moves the sun with them', async () => {
    const user = userEvent.setup()
    renderWalk()
    await waitFor(() => expect(scene.opts).not.toBeNull())

    const months = screen.getByRole('group', { name: 'Month' })
    await user.click(within(months).getByRole('button', { name: /^June,/ }))
    expect(within(months).getByRole('button', { name: /^June,/ }).getAttribute('aria-pressed')).toBe('true')

    const times = screen.getByRole('group', { name: 'Time of day' })
    await user.click(within(times).getByRole('button', { name: /^2:00 PM,/ }))
    expect(scene.walk.stop).toHaveBeenCalled()
    expect(scene.walk.setTime).toHaveBeenLastCalledWith(2027, 6, expect.any(Number), 14 * 60)
    expect(screen.getByText(/June \d+, 2:00 PM/)).toBeTruthy()
  })

  it('switches viewpoint and shows the walk pad only in walk view', async () => {
    const user = userEvent.setup()
    renderWalk()
    await waitFor(() => expect(scene.opts).not.toBeNull())
    expect(screen.queryByRole('button', { name: 'Step forward' })).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Walk' }))
    expect(scene.walk.setView).toHaveBeenCalledWith('walk')
    await user.click(screen.getByRole('button', { name: 'Step forward' }))
    expect(scene.walk.step).toHaveBeenCalledWith(1, 0)
  })

  it('renders a still and offers to save it once loaded', async () => {
    const user = userEvent.setup()
    renderWalk()
    await waitFor(() => expect(scene.opts).not.toBeNull())
    expect(screen.queryByRole('button', { name: 'Render view' })).toBeNull()
    act(() => scene.opts!.onLoaded())
    await user.click(await screen.findByRole('button', { name: 'Render view' }))
    expect(scene.walk.renderStill).toHaveBeenCalled()
    act(() => scene.opts!.onStill(40))
    expect(await screen.findByText('Rendering still')).toBeTruthy()
    act(() => scene.opts!.onStill(200))
    expect(await screen.findByText('Still ready')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Back to live' }))
    expect(scene.walk.stopStill).toHaveBeenCalled()
  })
})
