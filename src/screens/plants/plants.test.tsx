import { describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Plants } from '../Plants'
import { fileApi, filePlants, loadedStore } from '../../test/store'
import { ApiError } from '../../store/api'
import { renderScreen } from '../../test/render'

async function show() {
  const store = await loadedStore()
  const edit = vi.spyOn(store, 'editPlants')
  renderScreen(<Plants />, { store, route: '/plants' })
  return { store, edit, user: userEvent.setup() }
}

const table = () => screen.getByRole('table', { name: 'Plants' })
const bodyRows = () => within(table()).getAllByRole('row').slice(1)
const field = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement

describe('Plants', () => {
  it('lists every plant from the data', async () => {
    await show()
    expect(bodyRows()).toHaveLength(filePlants.length)
    expect(within(table()).getByRole('button', { name: 'Kale Premier Blend' })).toBeTruthy()
  })

  it('searches by name, variety or family', async () => {
    const { user } = await show()
    await user.type(screen.getByRole('searchbox', { name: 'Search plants' }), 'tomato')
    expect(bodyRows()).toHaveLength(5)
  })

  it('filters by bed and by family', async () => {
    const { user } = await show()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Bed' }), 'B3')
    expect(bodyRows()).toHaveLength(4)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Bed' }), '')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Family' }), 'brassica')
    expect(bodyRows().length).toBe(filePlants.filter(p => p.family === 'brassica').length)
  })

  it('opens a plant in the editor', async () => {
    const { user } = await show()
    await user.click(within(table()).getByRole('button', { name: 'Kale Premier Blend' }))
    const editor = screen.getByRole('region', { name: 'Plant editor' })
    expect(within(editor).getByRole('heading', { name: 'Kale Premier Blend' })).toBeTruthy()
    expect(field('Id').value).toBe('kale-premier-blend')
    expect((screen.getByRole('combobox', { name: 'Bed of this plant' }) as HTMLSelectElement).value).toBe('A3')
  })

  it('edits a name on blur as one edit', async () => {
    const { store, edit, user } = await show()
    await user.click(within(table()).getByRole('button', { name: 'Kale Premier Blend' }))
    await user.clear(field('Name'))
    await user.type(field('Name'), 'Collards')
    expect(edit).not.toHaveBeenCalled()
    await user.tab()
    expect(edit).toHaveBeenCalledTimes(1)
    expect(store.getState().plants.find(p => p.id === 'kale-premier-blend')!.name).toBe('Collards')
  })

  it('Add opens an empty form and saves nothing until Add to plants', async () => {
    const { store, edit, user } = await show()
    await user.selectOptions(screen.getByRole('combobox', { name: 'Bed' }), 'B3')
    await user.click(screen.getByRole('button', { name: 'Add plant' }))
    const editor = screen.getByRole('region', { name: 'Plant editor' })
    expect(within(editor).getByRole('heading', { name: 'New plant' })).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: 'Id' })).toBeNull()
    expect(edit).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Add to plants' }))
    expect(edit).not.toHaveBeenCalled()
    expect(screen.getByText('Give the plant a name')).toBeTruthy()

    await user.type(field('Name'), 'Chard')
    await user.type(field('Variety'), 'Bright Lights')
    await user.click(screen.getByRole('button', { name: 'Add to plants' }))
    expect(edit).toHaveBeenCalledTimes(1)
    const added = store.getState().plants.at(-1)!
    expect(added).toMatchObject({ id: 'chard-bright-lights', name: 'Chard', variety: 'Bright Lights', tray: 1, bed: 'B3', season: 'spring' })
    expect(bodyRows()).toHaveLength(5)
    expect(field('Id').value).toBe('chard-bright-lights')
  })

  it('Cancel on a new plant leaves the list as it was', async () => {
    const { store, edit, user } = await show()
    await user.click(screen.getByRole('button', { name: 'Add plant' }))
    await user.type(field('Name'), 'Chard')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(edit).not.toHaveBeenCalled()
    expect(store.getState().plants).toHaveLength(filePlants.length)
    expect(screen.queryByRole('region', { name: 'Plant editor' })).toBeNull()
  })

  it('Add without a bed filter uses A1', async () => {
    const { store, user } = await show()
    await user.click(screen.getByRole('button', { name: 'Add plant' }))
    await user.type(field('Name'), 'Chard{Enter}')
    await user.click(screen.getByRole('button', { name: 'Add to plants' }))
    expect(store.getState().plants.at(-1)!.bed).toBe('A1')
  })

  it('Duplicate copies the plant with a -2 id', async () => {
    const { store, user } = await show()
    await user.click(within(table()).getByRole('button', { name: 'Kale Premier Blend' }))
    await user.click(screen.getByRole('button', { name: 'Duplicate' }))
    const plants = store.getState().plants
    expect(plants).toHaveLength(filePlants.length + 1)
    const i = plants.findIndex(p => p.id === 'kale-premier-blend')
    expect(plants[i + 1]).toMatchObject({ id: 'kale-premier-blend-2', name: 'Kale', variety: 'Premier Blend' })
    expect(field('Id').value).toBe('kale-premier-blend-2')
  })

  it('Delete asks first and removes on confirm', async () => {
    const { store, user } = await show()
    await user.click(within(table()).getByRole('button', { name: 'Kale Premier Blend' }))
    await user.click(screen.getByRole('button', { name: 'Delete' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Delete Kale Premier Blend?' })
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(store.getState().plants).toHaveLength(filePlants.length)

    await user.click(screen.getByRole('button', { name: 'Delete' }))
    await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
    expect(store.getState().plants.some(p => p.id === 'kale-premier-blend')).toBe(false)
    expect(bodyRows()).toHaveLength(filePlants.length - 1)
    expect(screen.queryByRole('region', { name: 'Plant editor' })).toBeNull()
  })

  it('shows the validator message for a duplicate id on the id field', async () => {
    const { store, user } = await show()
    await user.click(within(table()).getByRole('button', { name: 'Kale Premier Blend' }))
    await user.clear(field('Id'))
    await user.type(field('Id'), 'lettuce-mesclun{Enter}')
    expect(store.getState().status).toEqual({ kind: 'invalid', message: 'Two plants share the id lettuce-mesclun' })
    expect(field('Id').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText('Two plants share the id lettuce-mesclun')).toBeTruthy()
  })

  it('turns editing off while offline', async () => {
    const api = fileApi()
    api.getPlants = async () => {
      throw new ApiError(0)
    }
    const store = await loadedStore(api)
    renderScreen(<Plants />, { store, route: '/plants' })
    const user = userEvent.setup()
    expect((screen.getByRole('button', { name: 'Add plant' }) as HTMLButtonElement).disabled).toBe(true)
    await user.click(within(table()).getByRole('button', { name: 'Kale Premier Blend' }))
    expect(field('Name').disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Delete' }) as HTMLButtonElement).disabled).toBe(true)
  })
})

it('copies a chosen tray snapshot to one planting and leaves its next sowing empty', async () => {
  const store = await loadedStore()
  const user = userEvent.setup()
  const plant = store.getState().plants[0]!
  store.editTrays(() => [{
    id: 'first', name: 'First', sown: '2026-03-01', rows: 1, cols: 3,
    cells: [
      { cell: 0, seed: plant.seed!, state: 'up' },
      { cell: 1, seed: plant.seed!, state: 'failed' },
      { cell: 2, seed: plant.seed!, state: 'sown' },
    ],
  }])
  renderScreen(<Plants />, { store, route: '/plants' })
  await user.click(screen.getByText('Use counts from a tray'))
  await user.click(screen.getByRole('button', { name: 'Copy counts' }))
  expect(store.getState().plants[0]?.activity?.[0]).toMatchObject({ sown: 3, up: 1, failed: 1 })
  await user.click(screen.getByRole('button', { name: 'Add note' }))
  await user.type(screen.getByLabelText('Observation'), 'First leaves')
  await user.click(screen.getByRole('button', { name: 'Save activity' }))
  expect(store.getState().plants[0]?.activity?.[1]).toMatchObject({ text: 'First leaves', up: 1 })
  await user.click(screen.getByRole('button', { name: 'Plan another sowing' }))
  await user.click(screen.getByRole('button', { name: 'Add to plants' }))
  expect(store.getState().plants.at(-1)?.seed).toBe(plant.seed)
  expect(store.getState().plants.at(-1)?.activity).toBeUndefined()
})
