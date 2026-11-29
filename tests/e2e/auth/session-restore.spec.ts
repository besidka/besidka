import { expect, test } from '@playwright/test'
import {
  createUniqueUser,
  seedCookieConsent,
  signIn,
  signUpByApi,
  waitForHydration,
} from '../helpers/auth'
import { expectSessionUser } from '../helpers/two-factor'

test.use({
  storageState: {
    cookies: [],
    origins: [],
  },
})

test.describe('Session restore', () => {
  test('keeps the session across a reload and a new page', async ({
    page,
  }) => {
    test.setTimeout(45_000)

    const user = createUniqueUser('auth-restore')

    await seedCookieConsent(page)
    await signUpByApi(page, user)
    await page.context().clearCookies()
    await seedCookieConsent(page)
    await signIn(page, user.email, user.password)
    await expect(page).toHaveURL('/chats/new')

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
})
