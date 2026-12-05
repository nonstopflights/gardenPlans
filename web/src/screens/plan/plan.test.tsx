import { beforeAll, describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { PlanSun } from '../PlanSun'
import { project } from './BedMap'
import { loadedStore } from '../../test/store'
import { renderScreen, whereNow } from '../../test/render'
import type { GardenStore } from '../../store/garden'

let store: GardenStore
beforeAll(async () => {
  store = await loadedStore()
})

const show = (route: string) => renderScreen(<PlanSun />, { store, route })

describe('map projection', () => {
  it('puts u/v metres on the page with x = (u + 13.9)·s and y = (-10.2 - v)·s', () => {
    expect(project({ id: 'A4', u: -2.44, v: -11.33, L: 2.43, W: 1.35 }, 10)).toEqual({
      x: (-2.44 + 13.9) * 10,
      y: (-10.2 + 11.33) * 10,
      w: 2.43 * 10,
      h: 1.35 * 10,
      round: false,
    })
    const r = project({ id: 'R', u: -9.91, v: -10.95, d: 1.15 }, 10)
    expect(r.round).toBe(true)
    expect(r.w).toBe(r.h)
  })
})

describe('Plan and sun', () => {
  it('shows each bed on the map with its hours for the month', () => {
    show('/?month=6&view=map')
    const map = screen.getByRole('region', { name: 'Bed map' })
    expect(within(map).getByRole('button', { name: 'Bed A4, June, 9.3 hours' })).toBeTruthy()
    expect(within(map).getAllByRole('button', { name: /^Bed / })).toHaveLength(13)
    const r = within(map).getByRole('button', { name: /^Bed R,/ })
    expect(r.className).toContain('round')
  })

  it('picks the month from the month picker', async () => {
    const user = userEvent.setup()
    show('/?bed=A4&month=6&view=map')
    await user.click(screen.getByRole('button', { name: /^July,/ }))
    expect(whereNow()).toBe('/?bed=A4&month=7&view=map')
    expect(screen.getByRole('button', { name: /^July,/ }).getAttribute('aria-pressed')).toBe('true')
  })

  it('shows every bed as an equal tile and focuses one on tap', async () => {
    const user = userEvent.setup()
    show('/?bed=A4&month=6&view=map')
    const tiles = screen.getByRole('region', { name: 'Beds' })
    expect(within(tiles).getAllByRole('button')).toHaveLength(13)
    expect(within(tiles).getByRole('button', { name: /^Bed R,/ }).className).toContain('round')
    await user.click(within(tiles).getByRole('button', { name: /^Bed B3,/ }))
    expect(whereNow()).toBe('/?bed=B3&month=6&view=map')
    expect(screen.getByRole('heading', { name: 'Bed B3 in June' })).toBeTruthy()
  })

  it('selects a bed from the map', async () => {
    const user = userEvent.setup()
    show('/?month=6&view=map')
    await user.click(within(screen.getByRole('region', { name: 'Bed map' })).getByRole('button', { name: /^Bed A6,/ }))
    await waitFor(() => expect(whereNow()).toBe('/?month=6&view=map&bed=A6'))
  })

  it('shows what is planned in the bed and whether it gets its sun', () => {
    show('/?bed=A2&month=6&view=map')
    const planned = screen.getByRole('region', { name: 'Planned' })
    expect(within(planned).getByText(/Cherokee Purple/)).toBeTruthy()
    expect(within(planned).queryByText(/Mesclun/)).toBeNull() // spring
  })

  it('ranks seeds to sow for the bed and month', () => {
    show('/?bed=A4&month=5&view=map')
    const picks = screen.getByRole('region', { name: 'Best picks' })
    expect(within(picks).getByRole('heading', { name: 'Best to sow or set out in May' })).toBeTruthy()
    expect(within(picks).queryAllByRole('listitem').length).toBeLessThanOrEqual(3)
  })

  it('splits the day into five time-of-day bins', () => {
    show('/?bed=A2&month=6&view=map')
    const bins = screen.getByRole('region', { name: 'Sun by time of day' })
    expect(within(bins).getAllByRole('listitem').map(li => li.firstChild?.textContent)).toEqual([
      'Before 10',
      '10 to 12',
      '12 to 2',
      '2 to 4',
      'After 4',
    ])
  })

  it('opens the bed planner with crops placed by height', async () => {
    const user = userEvent.setup()
    show('/?bed=A2&month=6')
    await user.click(screen.getByRole('tab', { name: 'Bed planner' }))
    expect(whereNow()).toBe('/?bed=A2&month=6&view=planner')
    const layout = screen.getByRole('region', { name: 'Bed layout' })
    const tall = within(layout).getByRole('group', { name: 'North edge · tall' })
    expect(within(tall).getByText(/Cherokee Purple/)).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Bed B3' }))
    expect(whereNow()).toBe('/?bed=B3&month=6&view=planner')
  })

  it('links to the season editor for the bed and season', () => {
    show('/?bed=A4&month=7&view=map')
    const link = screen.getByRole('link', { name: 'Edit season' })
    expect(link.getAttribute('href')).toBe('/season?bed=A4&season=summer')
  })

  it('opens on the nearest season month when the URL has none outside Mar–Oct', () => {
    show('/?month=12')
    const picker = screen.getByRole('group', { name: 'Month' })
    const pressed = within(picker).getAllByRole('button', { pressed: true })
    expect(pressed.length).toBe(1)
    expect(Number(pressed[0].dataset.month)).toBeGreaterThanOrEqual(3)
    expect(Number(pressed[0].dataset.month)).toBeLessThanOrEqual(10)
  })
})

describe('Plan and sun, month by month', () => {
  it('opens on the month scrubber with every bed as a tile', () => {
    show('/?month=6')
    expect(screen.getByRole('tab', { name: 'Month by month' }).getAttribute('aria-selected')).toBe('true')
    const beds = screen.getByRole('region', { name: 'Beds' })
    expect(within(beds).getAllByRole('button')).toHaveLength(13)
    expect(within(beds).getByRole('button', { name: 'Bed A4, June, 9.3 hours' })).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('steps the month with the arrows and the keyboard', async () => {
    const user = userEvent.setup()
    show('/?month=6')
    await user.click(screen.getByRole('button', { name: 'Next month' }))
    expect(whereNow()).toBe('/?month=7')
    await user.keyboard('{ArrowLeft}{ArrowLeft}')
    expect(whereNow()).toBe('/?month=5')
    await user.click(screen.getByRole('button', { name: 'Previous month' }))
    await user.click(screen.getByRole('button', { name: 'Previous month' }))
    expect(whereNow()).toBe('/?month=3')
    // The season has ends: March doesn't step back to October.
    expect(screen.getByRole('button', { name: 'Previous month' }).hasAttribute('disabled')).toBe(true)
    await user.keyboard('{ArrowLeft}')
    expect(whereNow()).toBe('/?month=3')
  })

  it('shows the garden numbers and the biggest changes from last month', () => {
    show('/?month=4')
    expect(within(screen.getByRole('region', { name: 'Biggest changes' })).getAllByRole('button')).toHaveLength(4)
    show('/?month=3')
    expect(within(screen.getAllByRole('region', { name: 'Biggest changes' })[1]).queryAllByRole('button')).toHaveLength(0)
  })

  it('opens a bed sheet with its season, sun by time of day and starts', async () => {
    const user = userEvent.setup()
    show('/?month=6')
    await user.click(within(screen.getByRole('region', { name: 'Beds' })).getByRole('button', { name: /^Bed A2,/ }))
    expect(whereNow()).toBe('/?month=6&bed=A2')
    const sheet = screen.getByRole('dialog', { name: 'Bed A2' })
    expect(within(within(sheet).getByRole('region', { name: 'Planned' })).getAllByText(/Cherokee Purple/).length).toBeGreaterThan(0)
    expect(within(within(sheet).getByRole('region', { name: 'Sun by time of day' })).getAllByRole('listitem')).toHaveLength(5)
    expect(within(within(sheet).getByRole('region', { name: 'Best starts' })).getAllByRole('listitem').length).toBeGreaterThan(0)
    await user.click(within(sheet).getByRole('button', { name: /^August,/ }))
    expect(whereNow()).toBe('/?month=8&bed=A2')
    await user.click(within(sheet).getByRole('button', { name: 'Close bed' }))
    expect(whereNow()).toBe('/?month=8')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('limits starts to packets on the shelf', async () => {
    const user = userEvent.setup()
    show('/?month=6&bed=B3')
    const starts = within(screen.getByRole('dialog')).getByRole('region', { name: 'Best starts' })
    const sw = within(starts).getByRole('switch', { name: /On the shelf only/ })
    await user.click(sw)
    expect(sw.getAttribute('aria-checked')).toBe('true')
    expect(within(starts).queryByText('Wish list')).toBeNull()
  })
})
