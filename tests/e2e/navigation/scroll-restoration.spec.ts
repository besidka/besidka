import { expect, test } from '@playwright/test'

test.use({ storageState: { cookies: [], origins: [] } })

// vue-router is patched to keep scroll positions out of browser storage
// (docs/dependency-holds.md). Run this after every vue-router upgrade.
test('Back restores the scroll position without storing the URL', async ({
  page,
}) => {
  const scroller = page.locator('.overflow-y-auto').first()

  await page.goto('/privacy-policy?utm_source=scroll-test')
  await page.waitForFunction(() => {
    return window.useNuxtApp?.()?.isHydrating === false
  })
  await scroller.evaluate((element) => {
    element.scrollTop = 1200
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
