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

test('the full-size view steps through the reply images with the arrow '
  + 'keys', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(SCENARIO_PATH)
  await waitForHydration(page)

  await page.getByTestId('generated-image-preview-trigger').first().click()

  const dialog = page.getByTestId('image-preview-modal')
  const position = page.getByTestId('image-preview-position')
  const title = dialog.locator('h2')

  await expect(dialog).toBeVisible()
  await expect(position).toHaveText('1 of 6')
  await expect(page.getByTestId('image-preview-previous'))
    .toHaveAttribute('aria-disabled', 'true')

  const firstName = await title.textContent()

  await page.keyboard.press('ArrowRight')
  await expect(position).toHaveText('2 of 6')
  await expect(title).not.toHaveText(firstName ?? '')

  await page.getByTestId('image-preview-next').click()
  await expect(position).toHaveText('3 of 6')

  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await expect(position).toHaveText('1 of 6')
  await expect(title).toHaveText(firstName ?? '')
})

test('the full-size view keeps the file name readable at 390 px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(SCENARIO_PATH)
  await waitForHydration(page)

  await page.getByTestId('generated-image-preview-trigger').first().click()

  const dialog = page.getByTestId('image-preview-modal')
  const title = dialog.locator('h2')
  const gallery = page.getByTestId('image-preview-gallery')

  await expect(dialog).toBeVisible()
  await expect(gallery).toBeVisible()

  const titleBox = await title.boundingBox()
  const galleryBox = await gallery.boundingBox()

  expect(titleBox?.width ?? 0).toBeGreaterThan(150)
  expect(galleryBox?.y ?? 0)
    .toBeGreaterThanOrEqual((titleBox?.y ?? 0) + (titleBox?.height ?? 0))

  for (let step = 2; step <= 6; step += 1) {
    await page.keyboard.press('ArrowRight')
    await expect(page.getByTestId('image-preview-position'))
      .toHaveText(`${step} of 6`)
  }

  await expect(title).toHaveText(/^step-6-assembled-booklet/)

  const longTitleBox = await title.boundingBox()
  const closeBox = await page.getByTestId('image-preview-close').boundingBox()
  const titleScroll = await title.evaluate((element) => {
    return {
      client: element.clientWidth,
      scroll: element.scrollWidth,
    }
  })

  expect(titleScroll.scroll).toBeGreaterThan(titleScroll.client)
  expect(longTitleBox?.width ?? 0).toBeGreaterThan(150)
  expect(Math.abs(
    ((closeBox?.y ?? 0) + (closeBox?.height ?? 0) / 2)
    - ((longTitleBox?.y ?? 0) + (longTitleBox?.height ?? 0) / 2),
  )).toBeLessThan(4)
  expect(closeBox?.x ?? 0)
    .toBeGreaterThan((longTitleBox?.x ?? 0) + (longTitleBox?.width ?? 0))
})
