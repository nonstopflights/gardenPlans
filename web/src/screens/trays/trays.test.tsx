import { describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Trays } from '../Trays'
import { fileApi, loadedStore } from '../../test/store'
import { renderScreen, whereNow } from '../../test/render'
import type { Tray } from '../../data/types'
import { germination, nextState, upPercent, yearTotals } from './germination'

const TRAY: Tray = {
  id: 'tray-1',
  name: 'Tray 1',
  sown: '2027-03-01',
  rows: 2,
  cols: 3,
  cells: [
    { cell: 0, seed: 'tomato-mushroom-basket', state: 'up' },
    { cell: 1, seed: 'tomato-mushroom-basket', state: 'failed' },
    { cell: 2, seed: 'tomato-mushroom-basket', state: 'sown' },
  ],
}

async function show(trays: Tray[] | null = [TRAY], route = '/trays') {
  const api = fileApi()
  api.getTrays = vi.fn(async () => (trays === null ? null : structuredClone(trays)))
  const store = await loadedStore(api)
  const edit = vi.spyOn(store, 'editTrays')
  renderScreen(<Trays />, { store, route })
  return { store, edit, api, user: userEvent.setup() }
}

const cell = (n: number) => document.querySelector<HTMLElement>(`[data-cell="${n}"]`)!

describe('germination helpers', () => {
  it('counts each variety and the year', () => {
    expect(germination(TRAY.cells)).toEqual([{ seed: 'tomato-mushroom-basket', cells: 3, up: 1, failed: 1, waiting: 1 }])
    expect(upPercent({ up: 1, failed: 1 })).toBe(50)
    expect(upPercent({ up: 2, failed: 0 })).toBe(100)
    expect(upPercent({ up: 0, failed: 0 })).toBeNull()
    expect(yearTotals([TRAY, { ...TRAY, id: 'x', sown: '2026-04-01' }], '2027')).toMatchObject({ trays: 1, cells: 3, up: 1 })
    expect([nextState('sown'), nextState('up'), nextState('failed')]).toEqual(['up', 'failed', 'sown'])
  })
})

describe('Trays', () => {
  it('shows an empty state and starts a 6 × 12 tray', async () => {
    const { store, user } = await show([])
    await user.click(screen.getByRole('button', { name: 'Start a tray' }))
    const [tray] = store.getState().trays
    expect(tray).toMatchObject({ id: 'tray-1', name: 'Tray 1', rows: 6, cols: 12, cells: [] })
    expect(whereNow()).toBe('/trays?tray=tray-1')
    expect(screen.getAllByRole('gridcell')).toHaveLength(72)
  })

  it('offers one way to add a tray when there are none', async () => {
    await show([])
    expect(screen.queryByRole('button', { name: 'New tray' })).toBeNull()
  })

  it('turns the tray a quarter on a phone and keeps cell names', async () => {
    const mm = vi.fn((q: string) => ({ matches: q.includes('max-width'), addEventListener() {}, removeEventListener() {} }))
    vi.stubGlobal('matchMedia', mm)
    try {
      await show()
      const rows = screen.getAllByRole('row')
      expect(rows).toHaveLength(3)
      expect(within(rows[0]!).getAllByRole('gridcell').map(c => c.dataset.cell)).toEqual(['0', '3'])
      expect(cell(3).getAttribute('aria-label')).toBe('Row 2, cell 1: empty')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('drops a stroke the browser cancels', async () => {
    const { store, edit, user } = await show()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Seed' }), 'tomato-mushroom-basket')
    fireEvent.pointerDown(cell(3))
    fireEvent.pointerCancel(cell(3))
    expect(edit).not.toHaveBeenCalled()
    expect(store.getState().trays[0]!.cells).toHaveLength(3)
  })

  it('shows cell states and germination per variety', async () => {
    await show()
    expect(cell(0).getAttribute('aria-label')).toBe('Row 1, cell 1: Tomato Mushroom Basket, up')
    expect(cell(1).dataset.state).toBe('failed')
    expect(cell(3).dataset.state).toBe('empty')
    const stats = screen.getByRole('complementary', { name: 'Germination' })
    expect(within(stats).getByRole('img', { name: '1 up, 1 failed, 1 waiting of 3' })).toBeTruthy()
    expect(within(stats).getAllByText('50%').length).toBeGreaterThan(0)
  })

  it('sows a dragged stroke as one edit', async () => {
    const { store, edit, user } = await show()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Seed' }), 'tomato-mushroom-basket')
    fireEvent.pointerDown(cell(3))
    fireEvent.pointerMove(cell(4))
    fireEvent.pointerMove(cell(5))
    fireEvent.pointerUp(cell(5))
    expect(edit).toHaveBeenCalledTimes(1)
    expect(store.getState().trays[0]!.cells.map(c => [c.cell, c.state])).toEqual([
      [0, 'up'],
      [1, 'failed'],
      [2, 'sown'],
      [3, 'sown'],
      [4, 'sown'],
      [5, 'sown'],
    ])
    store.undo()
    expect(store.getState().trays[0]!.cells).toHaveLength(3)
  })

  it('checks a cell forward and clears cells', async () => {
    const { store, user } = await show()
    await user.click(screen.getByRole('button', { name: 'Check' }))
    fireEvent.pointerDown(cell(2))
    fireEvent.pointerUp(cell(2))
    expect(store.getState().trays[0]!.cells[2]!.state).toBe('up')

    await user.click(screen.getByRole('button', { name: 'Clear' }))
    fireEvent.pointerDown(cell(0))
    fireEvent.pointerMove(cell(1))
    fireEvent.pointerUp(cell(1))
    expect(store.getState().trays[0]!.cells.map(c => c.cell)).toEqual([2])
  })

  it('applies the mode to a cell from the keyboard', async () => {
    const { store, user } = await show()
    await user.click(screen.getByRole('button', { name: 'Check' }))
    cell(2).focus()
    await user.keyboard('{Enter}')
    expect(store.getState().trays[0]!.cells[2]!.state).toBe('up')
  })

  it('locks the size once cells are sown, and deletes a tray after confirming', async () => {
    const { store, user } = await show()
    expect((screen.getByRole('combobox', { name: 'Size' }) as HTMLSelectElement).disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Delete tray' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    expect(store.getState().trays).toEqual([])
  })

  it('is read-only with a note when the server has no tray tables', async () => {
    const { edit } = await show(null)
    expect(screen.getByRole('status', { name: 'Trays read-only' }).textContent).toContain('db/003_trays.sql')
    expect((screen.getByRole('button', { name: 'Start a tray' }) as HTMLButtonElement).disabled).toBe(true)
    expect(edit).not.toHaveBeenCalled()
  })
})
