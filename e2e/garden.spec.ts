import { expect, test, type Page } from '@playwright/test'
import { E2E_PASSWORD, MOCK_PORT, createMockPostgrest } from './mock-postgrest'

const mock = createMockPostgrest(MOCK_PORT)

test.beforeAll(() => mock.start())
test.afterAll(() => mock.stop())
test.beforeEach(() => mock.reset())

interface PlanBed {
  id: string
  summer?: { crop?: string }
}

/** The A4 summer crop of every save_planting the mock received, oldest first. */
function a4SummerSaves(): (string | undefined)[] {
  return mock.saves
    .filter(s => s.rpc === 'save_planting')
    .map(s => ((s.body as { plan: { beds: PlanBed[] } }).plan.beds.find(b => b.id === 'A4')?.summer?.crop))
}

const pill = (page: Page) => page.getByRole('status', { name: 'Save status' })
const screens = (page: Page) => page.getByRole('navigation', { name: 'Screens' })

test('edit the season and the plants, survive a reload and an outage', async ({ page }) => {
  // Sign in; Plan and sun shows all 13 beds.
  await page.goto('/')
  await page.getByLabel('Passphrase').fill(E2E_PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('tab', { name: 'Sun map' }).click()
  const map = page.getByRole('region', { name: 'Bed map' })
  await expect(map.getByRole('button', { name: /^Bed / })).toHaveCount(13)

  // July, A4, then on to its summer slot.
  await page.getByRole('button', { name: /^July,/ }).click()
  await map.getByRole('button', { name: /^Bed A4, July/ }).click()
  await page.getByRole('link', { name: 'Edit season' }).click()
  await expect(page).toHaveURL(/\/season\?bed=A4&season=summer/)

  const a4Summer = page.getByLabel('A4 summer crop')
  await a4Summer.fill('Tomatoes')
  await a4Summer.press('Enter')
  await expect.poll(a4SummerSaves).toContain('Tomatoes')
  await expect(pill(page)).toHaveText('Saved')

  // Plants: add one and name it Basil.
  await screens(page).getByRole('link', { name: 'Plants' }).click()
  await page.getByRole('button', { name: 'Add plant' }).click()
  const name = page.getByRole('region', { name: 'Plant editor' }).getByLabel('Name', { exact: true })
  await name.fill('Basil')
  await page.getByRole('button',{name:'Add to plants'}).click()
  await expect
    .poll(() => (mock.plants as { name: string }[]).some(p => p.name === 'Basil'))
    .toBe(true)
  await expect(pill(page)).toHaveText('Saved')

  // Both edits come back from the database after a reload.
  await page.reload()
  await expect(page.getByRole('region', { name: 'Plant list' }).getByRole('button', { name: 'Basil', exact: true })).toBeVisible()
  await screens(page).getByRole('link', { name: 'Season' }).click()
  await page.getByRole('button', { name: 'Edit text' }).click()
  await expect(page.getByLabel('A4 summer crop')).toHaveValue('Tomatoes')

  // PostgREST goes away mid-edit: the draft is kept and shown as offline, never as saved.
  await mock.stop()
  const saveCount = mock.saves.length
  await page.getByLabel('A4 summer crop').fill('Peppers')
  await page.getByLabel('A4 summer crop').press('Enter')
  await expect(pill(page)).toHaveText('Offline (retrying)')
  expect(mock.saves.length).toBe(saveCount)

  // Back up: the store's 30 s retry saves the draft.
  await mock.start()
  await expect(pill(page)).toHaveText('Saved', { timeout: 45_000 })
  expect(a4SummerSaves().at(-1)).toBe('Peppers')
})

test('sow a seed tray by dragging, check it, and keep it after a reload', async ({ page }, info) => {
  await page.goto('/trays')
  await page.getByLabel('Passphrase').fill(E2E_PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('button', { name: 'Start a tray' }).click()
  const grid = page.getByRole('grid', { name: 'Tray 1 cells' })
  await expect(grid.getByRole('gridcell')).toHaveCount(72)

  // Drag along the first row: one stroke sows six cells.
  async function drag(from: number, to: number) {
    const a = (await grid.locator(`[data-cell="${from}"]`).boundingBox())!
    const b = (await grid.locator(`[data-cell="${to}"]`).boundingBox())!
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 })
    await page.mouse.up()
  }
  await page.getByLabel('Seed', { exact: true }).selectOption('tomato-mushroom-basket')
  await drag(0, 5)
  await page.getByLabel('Seed', { exact: true }).selectOption({ index: 3 })
  await drag(12, 17)
  await expect(grid.locator('[data-state="sown"]')).toHaveCount(12)

  await page.getByRole('button', { name: 'Check' }).click()
  await drag(0, 3)
  await grid.locator('[data-cell="4"]').click()
  await grid.locator('[data-cell="4"]').click()
  await expect(grid.locator('[data-state="up"]')).toHaveCount(4)
  await expect(grid.locator('[data-state="failed"]')).toHaveCount(1)
  await expect(pill(page)).toHaveText(/Saved/)

  await page.reload()
  await expect(page.getByRole('grid', { name: 'Tray 1 cells' }).locator('[data-state="up"]')).toHaveCount(4)
  const shots = process.env.SHOTS_DIR
  if (shots) await page.screenshot({ path: `${shots}/trays-${info.project.name}.png`, fullPage: true })
})

test('type a packet into the seed library and move it to want', async ({ page }, info) => {
  await page.goto('/seeds')
  await page.getByLabel('Passphrase').fill(E2E_PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('button', { name: 'Add packet' }).click()
  await page.getByRole('button', { name: 'Type it' }).click()
  await page.getByLabel('Packet words').fill("Jimmy Nardello Sweet Italian Frying Pepper - Johnny's Selected Seeds\nDays to maturity: 75\nPlant spacing 12-18 inches")
  await page.getByRole('button', { name: 'Read the words' }).click()

  const form = page.getByRole('form', { name: 'Check the packet' })
  await expect(form.getByLabel('Crop')).toHaveValue('Pepper')
  await expect(form.getByRole('group', { name: 'Sun fit' })).toContainText('h of summer sun')
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/seeds-review-${info.project.name}.png`, fullPage: true })
  await form.getByRole('button', { name: 'Add to library' }).click()
  await expect(pill(page)).toHaveText(/Saved/)
  const saved = mock.saves.filter(s => s.rpc === 'save_seeds').at(-1)?.body as { items: { id: string; status: string }[] }
  expect(saved.items.find(s => s.id.startsWith('pepper-jimmy-nardello'))?.status).toBe('current')

  await page.reload()
  const library = page.getByRole('region', { name: 'Seed library' })
  await library.getByLabel('Find a seed').fill('nardello')
  await expect(library.getByText('Jimmy Nardello Sweet Italian Frying')).toBeVisible()
  const shots = process.env.SHOTS_DIR
  if (shots) await page.screenshot({ path: `${shots}/seeds-${info.project.name}.png`, fullPage: true })
})

test('a second planting has its own counts and packet after reload', async ({page})=>{
  await page.goto('/seeds')
  await page.getByLabel('Passphrase').fill(E2E_PASSWORD)
  await page.getByRole('button',{name:'Sign in'}).click()
  await page.getByLabel('Find a seed').fill('Mushroom Basket')
  await page.locator('.packet-row').first().click()
  await page.getByText('Plan a planting',{exact:true}).click()
  await page.getByRole('button',{name:'Add to plants'}).click()
  const click = (name:string)=>page.getByRole('button',{name,exact:true}).click()
  await click('Log sowing')
  await page.getByLabel('Seeds sown').fill('12')
  await click('Save activity')
  await click('Update germination')
  await page.getByLabel('Total sprouted').fill('11')
  await page.getByLabel('Total failed').fill('2')
  await click('Save activity')
  await expect(page.getByRole('alert')).toContainText('cannot exceed')
  await page.getByLabel('Total sprouted').fill('8')
  await click('Save activity')
  await click('Transplant')
  await page.getByLabel('Plants moving').fill('6')
  await click('Save activity')
  await expect(pill(page)).toHaveText('Saved')
  await page.reload()
  await page.getByLabel('Search plants').fill('Mushroom Basket')
  await page.locator('.row-button').last().click()
  await expect(page.getByText(/Moved 6 to bed/)).toBeVisible()
  await page.getByText('View packet and other plantings').click()
  await expect(page.locator('.packet-run')).toHaveCount(2)
})

test('season board assigns a variety across seasons and moves it independently', async ({ page }, info) => {
  await page.goto('/')
  await page.getByLabel('Passphrase').fill(E2E_PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await screens(page).getByRole('link', { name: 'Season' }).click()
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(button('Add to A1 spring')).toBeVisible()
  const basil = (where: string) => button('Manage Basil Genovese in ' + where)
  await button('Add to A5 fall').click()
  await button('Want').click()
  await page.getByLabel('Find seeds or plants').fill('Basil')
  await page.getByRole('button', { name: /Basil Genovese/ }).click()
  await basil('A5 fall').click()
  await button('Keep in A5 from spring through fall').click()
  await expect(basil('A5 spring')).toBeVisible()
  await button('Undo').click()
  await expect(basil('A5 spring')).toHaveCount(0)
  await expect(basil('A5 fall')).toBeVisible()
  await button('Add to A5 summer').click()
  await page.getByLabel('Keep in A5 from spring through fall').check()
  await page.getByRole('dialog').getByRole('button', { name: /Basil Genovese/ }).click()
  await expect(pill(page)).toHaveText('Saved')
  await page.reload()
  for (const season of ['spring', 'summer', 'fall']) await expect(basil('A5 ' + season)).toHaveCount(1)
  await expect(page.getByText('Rest under leaf mulch')).toBeVisible()
  if (info.project.name === 'desktop') {
    await basil('A5 summer').dragTo(button('Add to A6 summer'))
  } else {
    await basil('A5 summer').click()
    await page.getByRole('combobox').selectOption('A6 summer')
    await button('Move').click()
  }
  await expect(basil('A6 summer')).toBeVisible()
  await expect(basil('A5 summer')).toHaveCount(0)
  await expect(basil('A5 fall')).toHaveCount(1)
  await basil('A6 summer').click()
  await button('Remove from A6 summer').click()
  await expect(basil('A6 summer')).toHaveCount(0)
  expect(await page.evaluate('document.documentElement.scrollWidth <= innerWidth')).toBe(true)
})
