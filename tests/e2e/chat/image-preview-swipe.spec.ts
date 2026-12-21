import type { Page } from '@playwright/test'
import { devices, expect, test } from '@playwright/test'
import { waitForHydration } from '../helpers/auth'

const iPhone12 = devices['iPhone 12']
const SCENARIO_PATH = '/chats/test?scenario=run-code-images&messages=2'

test.use({
  viewport: iPhone12.viewport,
  screen: iPhone12.screen,
  deviceScaleFactor: iPhone12.deviceScaleFactor,
  isMobile: iPhone12.isMobile,
  hasTouch: iPhone12.hasTouch,
  userAgent: iPhone12.userAgent,
})

test.describe.configure({ timeout: 30_000 })

async function getBodyCenterY(page: Page): Promise<number> {
  const body = await page.getByTestId('image-preview-body').boundingBox()

  if (!body) {
    throw new Error('Image preview body is not visible')
  }

  return body.y + body.height / 2
}

async function touchSwipe(page: Page, fromX: number, toX: number) {
  const y = await getBodyCenterY(page)
  const client = await page.context().newCDPSession(page)
  const steps = 6

  await client.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: fromX, y, id: 1 }],
  })

  for (let step = 1; step <= steps; step += 1) {
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: fromX + ((toX - fromX) * step) / steps, y, id: 1 }],
    })
  }

  await client.send('Input.dispatchTouchEvent', {
    type: 'touchEnd',
    touchPoints: [],
  })
  await client.detach()
}

async function touchDoubleTap(page: Page, x: number) {
  const y = await getBodyCenterY(page)
  const client = await page.context().newCDPSession(page)

  for (let tap = 0; tap < 2; tap += 1) {
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x, y, id: 1 }],
    })
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    })
  }

  await client.detach()
}

async function getZoomTransform(page: Page): Promise<string> {
  return await page.getByTestId('image-preview-surface').evaluate((element) => {
    return getComputedStyle(element).transform
  })
}

async function sampleSlideOffsets(page: Page): Promise<number[]> {
  return await page.evaluate(async () => {
    const offsets: number[] = []
    const startedAt = performance.now()

    while (performance.now() - startedAt < 350) {
      const body = document.querySelector(
        '[data-testid="image-preview-body"]',
      )
      const slides = document.querySelectorAll(
        '[data-testid="image-preview-slide"]',
      )

      slides.forEach((slide) => {
        offsets.push(Math.round(
          slide.getBoundingClientRect().left
          - (body?.getBoundingClientRect().left ?? 0),
        ))
      })

      await new Promise(requestAnimationFrame)
    }

    return offsets
  })
}

test('a swipe in the full-size view moves between the reply images', async ({
  page,
}) => {
  await page.goto(SCENARIO_PATH)
  await waitForHydration(page)

  await page.getByTestId('generated-image-preview-trigger').first().tap()

  const position = page.getByTestId('image-preview-position')

  await expect(page.getByTestId('image-preview-modal')).toBeVisible()
  expect(new Set(await sampleSlideOffsets(page))).toEqual(new Set([0]))
  await expect(position).toHaveText('1 of 6')

  const slides = page.getByTestId('image-preview-slide')

  await touchSwipe(page, 300, 90)
  await expect(position).toHaveText('2 of 6')
  await expect(slides).toHaveCount(2)
  await expect(slides).toHaveCount(1)

  await touchSwipe(page, 300, 90)
  await expect(position).toHaveText('3 of 6')

  await touchSwipe(page, 90, 300)
  await expect(position).toHaveText('2 of 6')

  await touchSwipe(page, 200, 180)
  await expect(position).toHaveText('2 of 6')

  await page.keyboard.press('Escape')
  await expect(page.getByTestId('image-preview-modal')).toBeHidden()

  await page.getByTestId('generated-image-preview-trigger').nth(1).tap()
  await expect(page.getByTestId('image-preview-modal')).toBeVisible()
  expect(new Set(await sampleSlideOffsets(page))).toEqual(new Set([0]))
  await expect(position).toHaveText('2 of 6')
})

test('a swipe on a zoomed-in image pans it and double tap still zooms out', async ({
  page,
}) => {
  await page.goto(SCENARIO_PATH)
  await waitForHydration(page)

  await page.getByTestId('generated-image-preview-trigger').first().tap()

  const position = page.getByTestId('image-preview-position')

  await expect(position).toHaveText('1 of 6')

  await touchSwipe(page, 300, 90)
  await expect(position).toHaveText('2 of 6')

  await touchDoubleTap(page, 195)
  await expect.poll(async () => {
    return await getZoomTransform(page)
  }).toMatch(/^matrix\(2\.5/)

  await touchSwipe(page, 90, 300)
  await expect(position).toHaveText('2 of 6')

  await touchDoubleTap(page, 195)
  await expect.poll(async () => {
    return await getZoomTransform(page)
  }).toMatch(/^matrix\(1, 0, 0, 1,|^none$/)

  await touchSwipe(page, 90, 300)
  await expect(position).toHaveText('1 of 6')

  await touchSwipe(page, 90, 300)
  await expect(position).toHaveText('1 of 6')
})
