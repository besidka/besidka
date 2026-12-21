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

async function touchSwipe(page: Page, fromX: number, toX: number) {
  const surface = await page.getByTestId('image-preview-surface').boundingBox()

  if (!surface) {
    throw new Error('Image preview surface is not visible')
  }

  const y = surface.y + surface.height / 2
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

test('a swipe in the full-size view moves between the reply images', async ({
  page,
}) => {
  await page.goto(SCENARIO_PATH)
  await waitForHydration(page)

  await page.getByTestId('generated-image-preview-trigger').first().tap()

  const position = page.getByTestId('image-preview-position')

  await expect(page.getByTestId('image-preview-modal')).toBeVisible()
  await expect(position).toHaveText('1 of 6')

  await touchSwipe(page, 300, 90)
  await expect(position).toHaveText('2 of 6')

  await touchSwipe(page, 300, 90)
  await expect(position).toHaveText('3 of 6')

  await touchSwipe(page, 90, 300)
  await expect(position).toHaveText('2 of 6')

  await touchSwipe(page, 200, 180)
  await expect(position).toHaveText('2 of 6')
})
