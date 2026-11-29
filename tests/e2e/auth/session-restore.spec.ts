import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import {
  createUniqueUser,
  seedCookieConsent,
  signIn,
  signUpByApi,
  waitForHydration,
} from '../helpers/auth'
import type { E2EAuthUser } from '../helpers/auth'
import { expectSessionUser } from '../helpers/two-factor'

test.use({
  storageState: {
    cookies: [],
    origins: [],
  },
})

async function signInNewUser(
  page: Page,
  prefix: string,
): Promise<E2EAuthUser> {
  const user = createUniqueUser(prefix)

  await seedCookieConsent(page)
  await signUpByApi(page, user)
  await page.context().clearCookies()
  await seedCookieConsent(page)
  await signIn(page, user.email, user.password)
  await expect(page).toHaveURL('/chats/new')

  return user
}

test.describe('Session restore', () => {
  test('keeps the session across a reload and a new page', async ({
    page,
  }) => {
    test.setTimeout(45_000)

    const user = await signInNewUser(page, 'auth-restore')

    await page.reload()
    await waitForHydration(page)
    await expect(page).toHaveURL('/chats/new')
    await expectSessionUser(page, user.email)

    const secondPage = await page.context().newPage()

    await secondPage.goto('/chats/new')
    await waitForHydration(secondPage)
    await expect(secondPage).toHaveURL('/chats/new')
    await expectSessionUser(secondPage, user.email)
  })

  test('restores the session in a new browser context from saved storage state', async ({
    page,
    browser,
  }) => {
    test.setTimeout(45_000)

    const user = await signInNewUser(page, 'auth-restore-context')
    const storageState = await page.context().storageState()
    const restoredContext = await browser.newContext({
      storageState,
      baseURL: test.info().project.use.baseURL,
    })

    try {
      const restoredPage = await restoredContext.newPage()

      await restoredPage.goto('/chats/new')
      await waitForHydration(restoredPage)
      await expect(restoredPage).toHaveURL('/chats/new')
      await expectSessionUser(restoredPage, user.email)
    } finally {
      await restoredContext.close()
    }
  })
})
