import { expect, test } from '@playwright/test'

test.use({ storageState: { cookies: [], origins: [] } })

test.describe('Shared chat page for crawlers', () => {
  test('answers 404 and noindex when the share does not exist', async ({
    page,
  }) => {
    const response = await page.goto('/shared/01AAAAAAAAAAAAAAAAAAAAAAAA')

    expect(response?.status()).toBe(404)
    expect(response?.headers()['x-robots-tag']).toBe('noindex, nofollow')
    await expect(page.getByTestId('shared-not-found')).toBeVisible()
  })

  test('answers 200 for an active share', async ({ page }) => {
    const response = await page.goto('/shared/test')

    expect(response?.status()).toBe(200)
    await expect(page.getByTestId('shared-chat-title')).toBeVisible()
  })
})
