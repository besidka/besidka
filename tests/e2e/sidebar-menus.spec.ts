import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { waitForHydration } from './helpers/auth'

const DESKTOP = { width: 1440, height: 900 }
const PHONES = [
  { width: 390, height: 844 },
  { width: 375, height: 553 },
]
const EDGE = 1

test.describe.configure({ timeout: 60_000 })

async function openChatPage(page: Page): Promise<void> {
  const response = await page.request.put('/api/v1/chats/new', {
    data: { parts: [{ type: 'text', text: 'Sidebar menus' }], tools: [] },
  })

  expect(response.ok()).toBe(true)

  const { slug } = await response.json()

  await page.goto(`/chats/${slug}`)
  await waitForHydration(page)
}

function getTriggers(page: Page) {
  return {
    user: page.locator('summary[aria-label="User Menu"]'),
    more: page.getByTestId('sidebar-more-features'),
  }
}

function getCard(trigger: Locator): Locator {
  return trigger.locator('xpath=..').locator('.dropdown-content')
}

async function expectInsideScreen(page: Page, card: Locator) {
  const size = page.viewportSize()!

  await expect(async () => {
    const box = (await card.locator('> *').boundingBox())!

    expect(box.x).toBeGreaterThanOrEqual(-EDGE)
    expect(box.y).toBeGreaterThanOrEqual(-EDGE)
    expect(box.x + box.width).toBeLessThanOrEqual(size.width + EDGE)
    expect(box.y + box.height).toBeLessThanOrEqual(size.height + EDGE)
  }).toPass({ timeout: 5_000 })
}

test.describe('sidebar cards with a mouse', () => {
  test.use({ viewport: DESKTOP })

  test('open on hover, one at a time, and lead to a page', async ({ page }) => {
    await page.goto('/chats/new')
    await waitForHydration(page)
    await page.getByTestId('sidebar').hover()

    const { user, more } = getTriggers(page)

    await user.hover()
    await expect(getCard(user)).toBeVisible()
    await expectInsideScreen(page, getCard(user))

    await more.hover()
    await expect(getCard(more)).toBeVisible()
    await expect(getCard(user)).toBeHidden()
    await expectInsideScreen(page, getCard(more))

    await getCard(more).getByRole('link', { name: 'Projects' }).click()
    await page.waitForURL('**/chats/projects')
    await expect(getCard(more)).toBeHidden()
  })

  test('a click on the button keeps the card open', async ({ page }) => {
    await page.goto('/chats/new')
    await waitForHydration(page)
    await page.getByTestId('sidebar').hover()

    const { user } = getTriggers(page)

    await user.hover()
    await expect(getCard(user)).toBeVisible()
    await user.click()
    await page.waitForTimeout(300)
    await expect(getCard(user)).toBeVisible()
  })

  test('a slanted move from the button reaches the first row',
    async ({ page }) => {
      await page.goto('/chats/new')
      await waitForHydration(page)
      await page.getByTestId('sidebar').hover()

      const { more } = getTriggers(page)

      await more.hover()

      const row = getCard(more).getByRole('link', { name: 'Projects' })

      await expect(row).toBeVisible()

      const box = (await row.boundingBox())!

      await page.mouse.move(
        box.x + box.width - 8,
        box.y + box.height / 2,
        { steps: 6 },
      )
      await page.waitForTimeout(400)
      await expect(row).toBeVisible()
      await row.click()
      await page.waitForURL('**/chats/projects')
    })

  test('Esc closes a card and gives focus back', async ({ page }) => {
    await page.goto('/chats/new')
    await waitForHydration(page)

    const { user } = getTriggers(page)

    await user.focus()
    await page.keyboard.press('Enter')
    await expect(getCard(user)).toBeVisible()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Escape')
    await expect(getCard(user)).toBeHidden()
    await expect(user).toBeFocused()
  })
})

for (const viewport of PHONES) {
  test.describe(`sidebar cards at ${viewport.width}x${viewport.height}`, () => {
    test.use({
      viewport,
      hasTouch: true,
      isMobile: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) '
        + 'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 '
        + 'Mobile/15E148 Safari/604.1',
    })

    test('open on a tap inside the screen, with Home in an open chat',
      async ({ page }) => {
        await openChatPage(page)

        const { user, more } = getTriggers(page)

        await expect(page.getByTestId('sidebar-chat-context')).toBeVisible()
        await user.tap()
        await expect(getCard(user)).toBeVisible()
        await expectInsideScreen(page, getCard(user))

        await more.tap()
        await expect(getCard(more)).toBeVisible()
        await expect(getCard(user)).toBeHidden()
        await expectInsideScreen(page, getCard(more))
        await expect(page.getByTestId('cookies-trigger-menu')).toBeVisible()

        await page.getByTestId('sidebar-home').tap()
        await page.waitForURL(/\/$/)
      })

    test('has search rows and a search field of 48 px', async ({ page }) => {
      await page.goto('/chats/new')
      await waitForHydration(page)
      await page.getByTestId('sidebar-search-trigger').tap()

      const modal = page.getByTestId('search-modal')

      await modal.locator('input').fill('chat')
      await expect(modal.locator('#search-option-new-chat')).toBeVisible()

      const heights = await modal
        .locator('[data-testid="search-command-row"], label.input')
        .evaluateAll((elements) => {
          return elements.map((element) => {
            return element.getBoundingClientRect().height
          })
        })

      expect(Math.min(...heights)).toBeGreaterThanOrEqual(48 - EDGE)
    })
  })
}

test.describe('sidebar cards on a tablet with a desktop browser', () => {
  test.use({ viewport: { width: 820, height: 1180 }, hasTouch: true })

  test('open and close on a tap', async ({ page }) => {
    await page.goto('/chats/new')
    await waitForHydration(page)

    const { user, more } = getTriggers(page)

    await more.tap()
    await page.waitForTimeout(400)
    await expect(getCard(more)).toBeVisible()
    await user.tap()
    await page.waitForTimeout(400)
    await expect(getCard(user)).toBeVisible()
    await expect(getCard(more)).toBeHidden()
    await user.tap()
    await expect(getCard(user)).toBeHidden()
  })
})

test.describe('search popup', () => {
  test.use({ viewport: DESKTOP })

  test('finds a page by its name and opens it with Enter',
    async ({ page }) => {
      await page.goto('/chats/new')
      await waitForHydration(page)

      const modal = page.getByTestId('search-modal')

      await expect(async () => {
        await page.keyboard.press('ControlOrMeta+k')
        await expect(modal).toBeVisible({ timeout: 1_000 })
      }).toPass({ timeout: 15_000 })

      await expect(modal.getByTestId('search-command-row')).toHaveCount(0)
      await modal.locator('input').fill('secur')
      await expect(modal.locator('#search-option-security')).toBeVisible()
      await page.keyboard.press('Enter')
      await page.waitForURL('**/profile/security')
    })
})
