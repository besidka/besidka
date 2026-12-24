import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

test.use({ storageState: { cookies: [], origins: [] } })

async function waitForHydrationEnd(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    return window.useNuxtApp?.()?.isHydrating === false
  })
}

// vue-router is patched to keep scroll positions out of browser storage
// (docs/dependency-holds.md). Run this after every vue-router upgrade.
test('Back restores the scroll position without storing the URL', async ({
  page,
}) => {
  const scroller = page.locator('.overflow-y-auto').first()

  await page.goto('/privacy-policy?utm_source=scroll-test')
  await waitForHydrationEnd(page)
  // The container scrolls smoothly by default, so a plain `scrollTop` would
  // still be moving when the test leaves the page.
  await scroller.evaluate((element) => {
    element.scrollTo({ top: 1200, behavior: 'instant' })
  })
  await page.waitForTimeout(300)
  await page.evaluate(() => {
    return window.useNuxtApp?.().$router.push('/cookie-policy')
  })
  await expect(page).toHaveURL(/\/cookie-policy$/)
  await expect.poll(() => {
    return scroller.evaluate(element => element.scrollTop)
  }).toBe(0)

  await page.goBack()

  await expect(page).toHaveURL(/\/privacy-policy/)
  await expect.poll(() => {
    return scroller.evaluate(element => element.scrollTop)
  }).toBe(1200)

  const stored = await page.evaluate(() => {
    return JSON.stringify({ ...sessionStorage, ...localStorage })
  })

  expect(stored).not.toContain('scroll-test')
  expect(stored).not.toContain('vue-router')
})

test('Back from an anchor goes to the top after a reload', async ({ page }) => {
  const scroller = page.locator('.overflow-y-auto').first()

  // Not the page of the test above: a public page is cached on the server.
  await page.goto('/terms-of-use')
  await waitForHydrationEnd(page)

  const hash = await page.evaluate(() => {
    const headings = [...document.querySelectorAll('h2[id]')]

    return `#${headings.at(-1)?.id}`
  })

  await page.evaluate((target) => {
    return window.useNuxtApp?.().$router.push(target)
  }, hash)
  await expect.poll(() => {
    return scroller.evaluate(element => element.scrollTop)
  }).toBeGreaterThan(1000)
  await page.reload()
  await waitForHydrationEnd(page)
  await expect.poll(() => {
    return scroller.evaluate(element => element.scrollTop)
  }).toBeGreaterThan(1000)

  await page.goBack()

  await expect(page).toHaveURL(/\/terms-of-use$/)
  await expect.poll(() => {
    return scroller.evaluate(element => element.scrollTop)
  }).toBe(0)
})
