import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import {
  authenticateUserByApi,
  createUniqueUser,
  seedCookieConsent,
  waitForHydration,
} from '../helpers/auth'
import { writeToLocalDatabase } from '../helpers/local-database'

const THEME_SWITCHER = '[data-testid="theme-switcher"]'
const FEATURES = ['organizations', 'ui.color-themes']

declare global {
  interface Window {
    shownModes: string[]
  }
}

test.use({
  storageState: { cookies: [], origins: [] },
  colorScheme: 'dark',
})

test.describe.configure({ timeout: 90_000 })

/** An organization with only the light mode, and its owner as a site admin. */
function createLightOrganization(email: string, slug: string): void {
  const user = `(select id from users where email = '${email}')`
  const organization
    = `(select id from organizations where slug = '${slug}')`

  writeToLocalDatabase([
    `update users set email_verified = 1, two_factor_enabled = 1
      where email = '${email}'`,
    ...FEATURES.map((flag) => {
      return `insert into feature_grants (user_id, flag, effect, created_at)
        values (${user}, '${flag}', 'allow', unixepoch())`
    }),
    `insert into user_roles (user_id, role, created_at)
      values (${user}, 'admin', unixepoch())`,
    `insert into organizations (name, slug, color_mode, created_at, updated_at)
      values ('Light Labs', '${slug}', 'light', unixepoch(), unixepoch())`,
    `insert into organization_members
      (organization_id, user_id, role, created_at, updated_at)
      values (${organization}, ${user}, 'owner', unixepoch(), unixepoch())`,
  ].join(';'))
}

async function openSpace(page: Page, organizationId: string | null) {
  const { origin } = new URL(page.url())
  const response = await page.request.post(
    '/api/auth/organization/set-active',
    { data: { organizationId }, headers: { origin } },
  )

  expect(response.status()).toBe(200)
}

/** The card of the person renders its rows when it opens for the first time. */
async function openUserCard(page: Page): Promise<void> {
  await page.getByTestId('sidebar').hover()
  await page.locator('summary[aria-label="User Menu"]').hover()
  await expect(page.getByTestId('sidebar-preferences')).toBeVisible()
}

/** Every mode that a painted frame of the page had. */
async function recordModes(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.shownModes = []

    function record() {
      const mode = document.documentElement.dataset.theme ?? 'none'

      if (document.body && window.shownModes.at(-1) !== mode) {
        window.shownModes.push(mode)
      }

      requestAnimationFrame(record)
    }

    requestAnimationFrame(record)
  })
}

test('a space with only the light mode has no switcher and no dark frame',
  async ({ page }) => {
    const user = createUniqueUser('e2e-light')
    const slug = `light-${Date.now().toString(36)}`

    await seedCookieConsent(page)
    await authenticateUserByApi(page, user)
    createLightOrganization(user.email, slug)

    const features = await page.request.get('/api/v1/features')
    const [space] = (await features.json()).spaces

    expect(space).toMatchObject({ slug, colorMode: 'light' })

    await openSpace(page, space.id)
    await recordModes(page)

    for (const path of [
      '/chats/new',
      '/profile/preferences',
      '/admin',
      `/organizations/${slug}/settings`,
      '/profile/no-such-page',
    ]) {
      await page.goto(path)
      await waitForHydration(page)
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
      await expect(page.locator(THEME_SWITCHER), path).toHaveCount(0)
      expect(await page.evaluate(() => window.shownModes), path)
        .toEqual(['light'])
    }

    await page.goto('/profile/preferences')
    await waitForHydration(page)
    await openUserCard(page)
    await expect(page.locator(THEME_SWITCHER)).toHaveCount(0)
    await expect(page.getByTestId('appearance-mode-note'))
      .toContainText('Light Labs is always light.')
    await expect(page.locator('input[name="appearance-mode"]')).toHaveCount(0)

    await expect(async () => {
      await page.keyboard.press('ControlOrMeta+k')
      await expect(page.getByTestId('search-modal').locator('input'))
        .toBeVisible({ timeout: 1000 })
    }).toPass()
    await page.getByTestId('search-modal').locator('input').fill('theme')
    await expect(page.locator('#search-option-find-in-chats')).toBeVisible()
    await expect(page.locator('#search-option-theme')).toHaveCount(0)

    await page.goto('/')
    await waitForHydration(page)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(page.locator(THEME_SWITCHER).first()).toBeVisible()

    await openSpace(page, null)
    await page.goto('/chats/new')
    await waitForHydration(page)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await openUserCard(page)
    await expect(page.locator(THEME_SWITCHER)).toBeVisible()
  })

test('the page that is left keeps its mode until the next one shows',
  async ({ page }) => {
    const user = createUniqueUser('e2e-leave')
    const slug = `leave-${Date.now().toString(36)}`

    await seedCookieConsent(page)
    await authenticateUserByApi(page, user)
    createLightOrganization(user.email, slug)
    await openSpace(page, null)

    await page.goto(`/organizations/${slug}`)
    await waitForHydration(page)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')

    /** The layout of the profile then waits longer than its page. */
    await page.route('**/_nuxt/*.js', async (route) => {
      await new Promise(resolve => setTimeout(resolve, 300))
      await route.continue()
    })
    await page.evaluate(() => {
      window.shownModes = []

      function record() {
        const heading = document.querySelector('h1')?.textContent?.trim()
        const mode = `${heading}: ${document.documentElement.dataset.theme}`

        if (window.shownModes.at(-1) !== mode) {
          window.shownModes.push(mode)
        }

        requestAnimationFrame(record)
      }

      record()
    })
    await page.getByRole('link', { name: 'All organizations' }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(page.getByRole('link', { name: 'All organizations' }))
      .toHaveCount(0)

    const shownModes = await page.evaluate(() => window.shownModes)

    expect(shownModes).toContain('Light Labs: light')
    expect(shownModes).not.toContain('Light Labs: dark')
  })
