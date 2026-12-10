import { expect, test } from '@playwright/test'
import { waitForHydration } from '../helpers/auth'

const SCENARIO_PATH = '/chats/test?scenario=run-code-images&messages=2'

test.describe.configure({ timeout: 30_000 })

test('many generated images show as one carousel with arrows', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(SCENARIO_PATH)
  await waitForHydration(page)

  const carousel = page.getByTestId('generated-image-carousel')
  const track = page.getByTestId('generated-image-carousel-track')

  await expect(carousel).toBeVisible()
  await expect(carousel).toHaveAttribute('aria-label', '6 images')
  await expect(page.getByTestId('generated-image-carousel-item'))
    .toHaveCount(6)
  await expect(page.getByTestId('generated-image-carousel-previous'))
    .toBeDisabled()

  const next = page.getByTestId('generated-image-carousel-next')

  await expect(next).toBeEnabled()
  await next.click()

  await expect.poll(async () => {
    return await track.evaluate(element => element.scrollLeft)
  }).toBeGreaterThan(0)
  await expect(page.getByTestId('generated-image-carousel-previous'))
    .toBeEnabled()
  await expect(next).toBeEnabled()
  await expect.poll(async () => {
    return await track.evaluate((element) => {
      return getComputedStyle(element).maskImage
    })
  }).toMatch(/rgba\(0, 0, 0, 0\)[\s\S]*rgba\(0, 0, 0, 0\)/)
})

test('the carousel scrolls inside the bubble at 390 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(SCENARIO_PATH)
  await waitForHydration(page)

  const track = page.getByTestId('generated-image-carousel-track')

  await expect(track).toBeVisible()

  const widths = await page.evaluate(() => {
    const element = document.querySelector(
      '[data-testid="generated-image-carousel-track"]',
    ) as HTMLElement

    return {
      track: element.clientWidth,
      scroll: element.scrollWidth,
      page: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
    }
  })

  expect(widths.scroll).toBeGreaterThan(widths.track)
  expect(widths.page).toBeLessThanOrEqual(widths.viewport)
})
