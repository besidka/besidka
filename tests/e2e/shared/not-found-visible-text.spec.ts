import type { Locator } from '@playwright/test'
import { expect, test } from '@playwright/test'

const MISSING_SHARE_PATH = '/shared/01AAAAAAAAAAAAAAAAAAAAAAAA'
const HEADING = 'This shared chat is no longer available'
const EXPLANATION
  = 'The link may have expired, been revoked, or never existed.'

test.use({ storageState: { cookies: [], origins: [] } })

/**
 * Playwright calls an element visible when it has a box, even if something
 * else is painted over it. So compare the painted pixels with and without the
 * text.
 */
async function isTextPainted(text: Locator): Promise<boolean> {
  const painted = await text.screenshot({ animations: 'disabled' })

  await text.evaluate((element) => {
    element.style.color = 'transparent'
  })

  const withoutText = await text.screenshot({ animations: 'disabled' })

  await text.evaluate((element) => {
    element.style.color = ''
  })

  return !painted.equals(withoutText)
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`shows the text of a missing share over the page background, ${colorScheme}`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme })
    await page.goto(MISSING_SHARE_PATH)

    const block = page.getByTestId('shared-not-found')
    const heading = block.getByRole('heading', { name: HEADING })
    const explanation = block.getByText(EXPLANATION)

    await expect(heading).toBeVisible()
    expect(await isTextPainted(heading)).toBe(true)
    expect(await isTextPainted(explanation)).toBe(true)
  })
}
