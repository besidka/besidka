import { expect, test } from '@playwright/test'
import {
  createUniqueUser,
  recordLegalConsentByApi,
  seedCookieConsent,
  signOutByUi,
  signUpByApi,
  waitForHydration,
} from '../helpers/auth'
import { expectNoSession, expectSessionUser } from '../helpers/two-factor'

test.use({
  storageState: {
    cookies: [],
    origins: [],
  },
})

test.describe('Sign Out', () => {
  test('ends the session and sends protected routes back to signin', async ({
    page,
  }) => {
    test.setTimeout(30_000)

    const user = createUniqueUser('auth-signout')

    await seedCookieConsent(page)
    await signUpByApi(page, user)
    await recordLegalConsentByApi(page)

    await page.goto('/chats/new')
    await waitForHydration(page)
    await expectSessionUser(page, user.email)

    await signOutByUi(page)
    await expectNoSession(page)

    await page.goto('/chats/new')
    await page.waitForURL(/\/signin/)
    await expect(page.getByRole('button', {
      name: 'Sign in',
      exact: true,
    })).toBeVisible()
  })
})
