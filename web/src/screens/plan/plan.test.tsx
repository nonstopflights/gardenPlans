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
    show('/?month=6')
    const map = screen.getByRole('region', { name: 'Bed map' })
    expect(within(map).getByRole('button', { name: 'Bed A4, June, 9.3 hours' })).toBeTruthy()
    expect(within(map).getAllByRole('button', { name: /^Bed / })).toHaveLength(13)
    const r = within(map).getByRole('button', { name: /^Bed R,/ })
    expect(r.className).toContain('round')
  })

  it('picks the month from the month picker', async () => {
    const user = userEvent.setup()
    show('/?bed=A4&month=6')
    await user.click(screen.getByRole('button', { name: 'July' }))
    expect(whereNow()).toBe('/?bed=A4&month=7')
    expect(screen.getByRole('button', { name: 'July' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('selects bed and month from a heat-grid cell', async () => {
    const user = userEvent.setup()
    show('/?bed=A4&month=6')
    const grid = screen.getByRole('region', { name: 'Sun by month' })
    expect(within(grid).getAllByRole('row')).toHaveLength(14) // header + 13 beds
    await user.click(within(grid).getByRole('button', { name: 'Bed B3, July, 8.9 hours' }))
    expect(whereNow()).toBe('/?bed=B3&month=7')
    const inspector = screen.getByRole('region', { name: 'Inspector' })
    expect(within(inspector).getByRole('heading', { name: 'Bed B3' })).toBeTruthy()
  })

  it('selects a bed from the map', async () => {
    const user = userEvent.setup()
    show('/?month=6')
    await user.click(within(screen.getByRole('region', { name: 'Bed map' })).getByRole('button', { name: /^Bed A6,/ }))
    await waitFor(() => expect(whereNow()).toBe('/?month=6&bed=A6'))
  })

  it('inspects a bed: hours, bars, time-of-day bins, crop and plants', () => {
    show('/?bed=A2&month=6')
    const inspector = screen.getByRole('region', { name: 'Inspector' })
    expect(within(inspector).getByText('8.7 h')).toBeTruthy()
    expect(within(inspector).getByText('Tomato Cherokee Purple')).toBeTruthy()
    expect(within(inspector).queryByText('Lettuce Mesclun')).toBeNull() // spring
    expect(within(inspector).getByText('Tomatoes: Cherokee Purple, Costoluto Genovese, Buratino')).toBeTruthy()
    const bars = within(inspector).getByRole('list', { name: 'Hours by month' })
    expect(within(bars).getAllByRole('listitem')).toHaveLength(8)
    const bins = within(inspector).getByRole('table', { name: 'Sun by time of day' })
    const labels = within(bins).getAllByRole('rowheader').map(c => c.textContent)
    expect(labels).toEqual(['Before 10', '10–12', '12–2', '2–4', 'After 4'])
  })

  it('links to the season editor for the bed and season', () => {
    show('/?bed=A4&month=7')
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
