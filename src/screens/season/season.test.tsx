import { describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Season } from '../Season'
import { fileApi, loadedStore } from '../../test/store'
import { ApiError } from '../../store/api'
import { renderScreen } from '../../test/render'
import type { GardenStore } from '../../store/garden'
import type { Slot } from '../../data/types'

async function show(route = '/season') {
  const store = await loadedStore()
  const edit = vi.spyOn(store, 'editPlanting')
  renderScreen(<Season />, { store, route })
  const toggle = screen.queryByRole('button', { name: 'Edit text' })
  if (toggle) await userEvent.click(toggle)
  return { store, edit }
}

const slotOf = (store: GardenStore, bed: string, season: 'spring' | 'summer' | 'fall'): Slot =>
  store.getState().planting!.beds.find(b => b.id === bed)![season]

const crop = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement

describe('Season', () => {
  it('has 13 beds by spring, summer and fall, each with crop, Resting and note', async () => {
    await show()
    const table = screen.getByRole('table', { name: 'Season plan 2027' })
    expect(within(table).getAllByRole('row')).toHaveLength(14)
    expect(within(table).getAllByRole('textbox', { name: / crop$/ })).toHaveLength(39)
    expect(within(table).getAllByRole('checkbox', { name: / empty this season$/ })).toHaveLength(39)
    expect(within(table).getAllByRole('textbox', { name: / note$/ })).toHaveLength(39)
    expect(crop('A4 summer crop').value).toBe('Onions until mid-July, then rest')
    expect((screen.getByRole('checkbox', { name: 'A5 fall empty this season' }) as HTMLInputElement).checked).toBe(true)
    expect((screen.getByRole('textbox', { name: 'A5 fall note' }) as HTMLInputElement).value).toBe('Rest under leaf mulch')
  })

  it('shows each bed with its height class and June sun', async () => {
    await show()
    const row = screen.getByRole('rowheader', { name: /^A4/ })
    expect(row.textContent).toContain('short · 9.3 h in June')
  })

  it('edits a crop once per committed change, on blur or Enter', async () => {
    const user = userEvent.setup()
    const { store, edit } = await show()
    const field = crop('A4 summer crop')
    await user.clear(field)
    await user.type(field, 'Okra')
    expect(edit).not.toHaveBeenCalled()
    await user.tab()
    expect(edit).toHaveBeenCalledTimes(1)
    expect(slotOf(store, 'A4', 'summer')).toEqual({ crop: 'Okra' })

    const fall = crop('A4 fall crop')
    await user.clear(fall)
    await user.type(fall, 'Garlic{Enter}')
    expect(edit).toHaveBeenCalledTimes(2)
    expect(slotOf(store, 'A4', 'fall')).toEqual({ crop: 'Garlic' })

    // Leaving a field unchanged is not an edit.
    await user.click(crop('A3 fall crop'))
    await user.tab()
    expect(edit).toHaveBeenCalledTimes(2)
  })

  it('stores Resting with the note and disables the crop field', async () => {
    const user = userEvent.setup()
    const { store } = await show()
    const note = screen.getByRole('textbox', { name: 'A4 spring note' })
    await user.type(note, 'Cover crop{Enter}')
    await user.click(screen.getByRole('checkbox', { name: 'A4 spring empty this season' }))
    expect(slotOf(store, 'A4', 'spring')).toEqual({ resting: true, note: 'Cover crop' })
    expect(crop('A4 spring crop').disabled).toBe(true)
  })

  it('marks a cleared crop invalid when it is not resting', async () => {
    const user = userEvent.setup()
    const { store } = await show()
    const field = crop('B5 spring crop')
    await user.clear(field)
    await user.tab()
    expect(field.getAttribute('aria-invalid')).toBe('true')
    expect(store.getState().status).toEqual({ kind: 'invalid', message: 'B5 spring: give a crop or mark it empty this season' })
    await user.click(screen.getByRole('checkbox', { name: 'B5 spring empty this season' }))
    expect(field.getAttribute('aria-invalid')).not.toBe('true')
  })

  it('treats a whitespace-only crop as blank', async () => {
    const user = userEvent.setup()
    await show()
    const field = crop('B5 summer crop')
    await user.clear(field)
    await user.type(field, '   ')
    await user.tab()
    expect(field.getAttribute('aria-invalid')).toBe('true')
  })

  it('focuses the cell named in the URL', async () => {
    await show('/season?bed=A4&season=summer')
    await waitFor(() => expect(document.activeElement).toBe(crop('A4 summer crop')))
  })

  it('disables editing while offline', async () => {
    const api = fileApi()
    api.getPlants = async () => {
      throw new ApiError(0)
    }
    const store = await loadedStore(api)
    expect(store.getState().online).toBe(false)
    renderScreen(<Season />, { store, route: '/season' })
    await userEvent.click(screen.getByRole('button', { name: 'Edit text' }))
    expect(crop('A1 spring crop').disabled).toBe(true)
    expect((screen.getByRole('checkbox', { name: 'A1 spring empty this season' }) as HTMLInputElement).disabled).toBe(true)
  })
})
