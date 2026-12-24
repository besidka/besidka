import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { waitForHydration } from '../helpers/auth'

const MODEL_TRIGGER = '[data-testid="current-model-trigger"]'
const MODEL_PANEL = '[data-testid="models-picker-panel"]'
const MODEL_SHEET = `dialog[open].modal-bottom${MODEL_PANEL}`

test.describe.configure({ timeout: 45_000 })

test.beforeEach(async ({ page, context }) => {
  await context.addCookies([
    {
      name: 'cookies_consent',
      value: JSON.stringify({
        v: 2,
        granted: ['necessary', 'preferences'],
        id: 'e2e-consent',
        date: new Date().toISOString(),
      }),
      domain: 'localhost',
      path: '/',
    },
  ])

  await page.route('**/api/v1/profiles/keys**', async (route) => {
    await route.fulfill({
      json: {
        keys: [
          { provider: 'google', hasKey: true },
          { provider: 'openai', hasKey: true },
        ],
      },
    })
  })
})

async function openNewChat(page: Page) {
  await page.goto('/chats/new')
  await waitForHydration(page)
  await expect(page.locator(MODEL_TRIGGER)).toBeVisible({ timeout: 15_000 })
}

test.describe('model of an open chat', () => {
  const ANSWERED_CHAT = '/chats/test?scenario=short&messages=2'

  test('is the model of its last reply, not the last pick', async ({
    page,
  }) => {
    await page.route(/\/api\/v1\/chats\/test(\?|$)/, async (route) => {
      const response = await route.fetch()
      const chat = await response.json()

      chat.messages.at(-1).usage = {
        model: 'gpt-5.4',
        provider: 'openai',
        inputTokens: 10,
        outputTokens: 5,
        totalTokens: 15,
      }
      await route.fulfill({ response, json: chat })
    })
    await openNewChat(page)

    const startName = await page.locator(MODEL_TRIGGER).innerText()

    expect(startName).not.toContain('GPT-5.4')

    await page.evaluate((path) => {
      const { $router } = (window as unknown as {
        useNuxtApp: () => { $router: { push: (to: string) => void } }
      }).useNuxtApp()

      $router.push(path)
    }, ANSWERED_CHAT)
    await expect(page.locator(MODEL_TRIGGER)).toContainText('GPT-5.4')

    await openNewChat(page)
    await expect(page.locator(MODEL_TRIGGER)).toHaveText(startName)
  })
})

test.describe('desktop', () => {
  test.use({ viewport: { width: 1280, height: 800 } })

  test('keeps the dropdown above the trigger', async ({ page }) => {
    await openNewChat(page)
    await page.locator(MODEL_TRIGGER).click()

    const panel = page.locator(MODEL_PANEL)

    await expect(panel).toBeVisible()
    await expect(panel).toHaveJSProperty('tagName', 'DIV')
    await expect(page.locator('[data-testid="models-picker-search"]'))
      .toBeFocused()
  })

  test('shows the favorite hint on a chat model row', async ({ page }) => {
    await openNewChat(page)
    await page.locator(MODEL_TRIGGER).click()

    const star = page.locator(MODEL_PANEL)
      .locator('[data-testid="model-favorite-toggle"]')
      .nth(1)

    // The panel can still scroll to the current model, which closes the hint.
    await expect(async () => {
      await page.mouse.move(0, 0)
      await star.hover()
      await expect(page.locator('.js-app-tooltip.tooltip-open'))
        .toBeVisible({ timeout: 1_000 })
    }).toPass({ timeout: 15_000 })
    await expect(page.locator('.js-app-tooltip .tooltip-content'))
      .toHaveText(/favorites/)
  })
})

test.describe('mobile', () => {
  test.use({ viewport: { width: 375, height: 812 } })

  test('opens a bottom sheet that only an explicit action closes',
    async ({ page }) => {
      await openNewChat(page)
      await page.locator(MODEL_TRIGGER).click()

      const sheet = page.locator(MODEL_SHEET)
      const search = sheet.locator('[data-testid="models-picker-search"]')

      await expect(sheet).toBeVisible()
      await expect(search).not.toBeFocused()
      await expect(sheet.locator('[data-testid="models-picker-rail"]'))
        .toBeVisible()

      const sheetBox = await sheet
        .locator('[data-testid="models-picker-sheet-box"]')
        .boundingBox()

      expect(sheetBox?.width).toBe(375)

      await sheet.locator('[data-testid="models-picker-filter-trigger"]')
        .click()
      await sheet.locator('[data-testid="models-picker-filter-chat"]').click()
      await sheet.locator('[data-testid="models-picker-filter-trigger"]')
        .click()

      await expect(sheet).toBeVisible()
      await expect(sheet.locator('[data-testid="models-picker-filter-section"]'))
        .toHaveCount(0)

      await search.click()
      await search.fill('gemini')

      await expect(sheet).toBeVisible()
      await expect(sheet.locator('[data-testid="models-picker-rail"]'))
        .toHaveCount(0)

      const gatewayRail = sheet.locator(
        '[data-testid="models-picker-gateway-rail"]',
      )

      await expect(gatewayRail).toBeInViewport({ ratio: 1 })

      await page.keyboard.press('Escape')

      await expect(sheet).toBeVisible()
      await expect(search).toHaveValue('')

      await sheet.locator('[data-testid="models-picker-close"]').click()

      await expect(page.locator(MODEL_SHEET)).toHaveCount(0)
      await expect(page.locator(MODEL_TRIGGER)).toBeFocused()
    })

  test('closes on a model pick and returns focus to the trigger',
    async ({ page }) => {
      await openNewChat(page)
      await page.locator(MODEL_TRIGGER).click()

      const sheet = page.locator(MODEL_SHEET)
      const choice = sheet
        .locator('[data-testid="models-picker-results"] button[aria-label^="Choose "]')
        .last()
      const label = await choice.getAttribute('aria-label')
      const modelName = label?.replace(/^Choose /, '') ?? ''

      await choice.scrollIntoViewIfNeeded()
      await choice.click()

      await expect(page.locator(MODEL_SHEET)).toHaveCount(0)
      await expect(page.locator(MODEL_TRIGGER)).toBeFocused()
      await expect(page.locator(MODEL_TRIGGER)).toContainText(modelName)
    })

  test('closes from the backdrop', async ({ page }) => {
    await openNewChat(page)
    await page.locator(MODEL_TRIGGER).click()

    await expect(page.locator(MODEL_SHEET)).toBeVisible()

    await page.mouse.click(187, 20)

    await expect(page.locator(MODEL_SHEET)).toHaveCount(0)
  })
})

test.describe('touch phone', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  })

  test('scrolls the selected model into view on every open',
    async ({ page }) => {
      await openNewChat(page)
      await page.locator(MODEL_TRIGGER).click()

      const choice = page.locator(MODEL_SHEET)
        .locator('[data-testid="models-picker-results"] button[aria-label^="Choose "]')
        .last()

      await choice.scrollIntoViewIfNeeded()
      await choice.click()
      await expect(page.locator(MODEL_SHEET)).toHaveCount(0)

      for (let open = 0; open < 2; open++) {
        await page.locator(MODEL_TRIGGER).click()

        const sheet = page.locator(MODEL_SHEET)
        const selected = sheet.locator(
          '[data-testid="models-picker-results"] [role="option"][aria-selected="true"]',
        )

        await expect(selected).toBeInViewport()

        await sheet.locator('[data-testid="models-picker-close"]').click()
        await expect(page.locator(MODEL_SHEET)).toHaveCount(0)
      }
    })
})
