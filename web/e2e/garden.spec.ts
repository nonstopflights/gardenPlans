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
  const map = page.getByRole('region', { name: 'Bed map' })
  await expect(map.getByRole('button', { name: /^Bed / })).toHaveCount(13)

  // July, A4, then on to its summer slot.
  await map.getByRole('button', { name: 'July', exact: true }).click()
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
  await name.press('Enter')
  await expect
    .poll(() => (mock.plants as { name: string }[]).some(p => p.name === 'Basil'))
    .toBe(true)
  await expect(pill(page)).toHaveText('Saved')

  // Both edits come back from the database after a reload.
  await page.reload()
  await expect(page.getByRole('region', { name: 'Plant list' }).getByRole('button', { name: /^Basil/ })).toBeVisible()
  await screens(page).getByRole('link', { name: 'Season' }).click()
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
