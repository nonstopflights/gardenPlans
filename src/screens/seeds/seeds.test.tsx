import { afterEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Seeds } from '../Seeds'
import { fileApi, loadedStore } from '../../test/store'
import { renderScreen } from '../../test/render'

const PAGE = 'Tomato, Green Zebra\nBaker Creek Heirloom Seeds\n80 days. Indeterminate.\nStart indoors 6-8 weeks before last frost.'

function stubServer(photo: boolean) {
  const fetchFn = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (url === '/api/packet/status') return Response.json({ photo })
    if (url === '/api/packet/link') return Response.json({ title: 'Tomato, Green Zebra', siteName: 'Baker Creek', text: PAGE })
    return new Response('{}', { status: 404 })
  })
  vi.stubGlobal('fetch', fetchFn)
  return fetchFn
}

async function show(photo = false) {
  const fetchFn = stubServer(photo)
  const store = await loadedStore(fileApi())
  const edit = vi.spyOn(store, 'editSeeds')
  renderScreen(<Seeds />, { store, route: '/seeds' })
  return { store, edit, fetchFn, user: userEvent.setup() }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Seeds', () => {
  it('reads a shop link into a packet to check, with a sun hint', async () => {
    const { store, fetchFn, user } = await show()
    const photo = await screen.findByRole('button', { name: 'Photo' })
    await vi.waitFor(() => expect(photo).toHaveProperty('disabled', true))
    await user.type(screen.getByLabelText('Shop page'), 'https://www.rareseeds.com/tomato-green-zebra')
    await user.click(screen.getByRole('button', { name: 'Read the page' }))

    const form = await screen.findByRole('form', { name: 'Check the packet' })
    expect(fetchFn).toHaveBeenCalledWith('/api/packet/link', expect.objectContaining({ method: 'POST' }))
    expect(within(form).getByLabelText('Crop')).toHaveProperty('value', 'Tomato')
    expect(within(form).getByLabelText('Variety')).toHaveProperty('value', 'Green Zebra')
    expect(within(form).getByLabelText('Height')).toHaveProperty('value', 'tall')
    expect(within(form).getByLabelText('Seed company')).toHaveProperty('value', 'Baker Creek Heirloom Seeds')
    expect(within(form).getByRole('group', { name: 'Sun fit' }).textContent).toContain('Wants 8 h of summer sun.')

    await user.click(within(form).getByRole('button', { name: 'Add to library' }))
    const added = store.getState().seeds.find(s => s.id === 'tomato-green-zebra')
    expect(added).toEqual({
      id: 'tomato-green-zebra',
      name: 'Tomato',
      variety: 'Green Zebra',
      family: 'tomato',
      height: 'tall',
      status: 'current',
      notes: 'Source: Baker Creek Heirloom Seeds; 80 days to maturity; start indoors 6-8 weeks before last frost.',
    })
  })

  it('warns about a packet already in the library', async () => {
    const { store, user } = await show()
    await user.click(screen.getByRole('button', { name: 'Type it' }))
    await user.type(screen.getByLabelText('Packet words'), 'Mushroom Basket Tomato')
    await user.click(screen.getByRole('button', { name: 'Read the words' }))
    const dup = screen.getByRole('status', { name: 'Already in the library' })
    expect(dup.textContent).toContain('Already in the library as Tomato Mushroom Basket (On hand).')

    await user.click(screen.getByRole('radio', { name: 'Want' }))
    await user.click(within(dup).getByRole('button', { name: 'Mark that one want' }))
    expect(store.getState().seeds.filter(s => s.id.startsWith('tomato-mushroom-basket'))).toEqual([expect.objectContaining({ status: 'want' })])
  })

  it('adds a second packet of the same variety under the next free id', async () => {
    const { store, user } = await show()
    await user.click(screen.getByRole('button', { name: 'Type it' }))
    await user.type(screen.getByLabelText('Packet words'), 'Mushroom Basket Tomato')
    await user.click(screen.getByRole('button', { name: 'Read the words' }))
    await user.click(screen.getByRole('button', { name: 'Add to library' }))
    expect(store.getState().seeds.find(s => s.id === 'tomato-mushroom-basket-2')).toMatchObject({ name: 'Tomato', variety: 'Mushroom Basket' })
  })

  it('moves a seed between on hand, want and used up', async () => {
    const { store, edit, user } = await show()
    await user.type(screen.getByLabelText('Find a seed'), 'warrior')
    const library = screen.getByRole('region', { name: 'Seed library' })
    await user.selectOptions(within(library).getByLabelText('warrior status'), 'past')
    expect(edit).toHaveBeenCalledTimes(1)
    expect(store.getState().seeds.find(s => s.id === 'onion-warrior')?.status).toBe('past')
  })

  it('offers the photo when the server can read photos', async () => {
    await show(true)
    const photo = await screen.findByRole('button', { name: 'Photo' })
    await vi.waitFor(() => expect(photo).toHaveProperty('disabled', false))
    expect(screen.getByRole('button', { name: /Take or choose a photo/ })).toHaveProperty('disabled', false)
  })
})
