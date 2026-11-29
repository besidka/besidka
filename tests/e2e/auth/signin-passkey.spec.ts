import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import type { E2EAuthUser } from '../helpers/auth'
import {
  createUniqueUser,
  recordLegalConsentByApi,
  seedCookieConsent,
  signOutByUi,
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

async function addVirtualAuthenticator(page: Page): Promise<void> {
  const client = await page.context().newCDPSession(page)

  await client.send('WebAuthn.enable')
  await client.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
    },
  })
}

async function disableConditionalMediation(page: Page): Promise<void> {
  await page.addInitScript(() => {
    PublicKeyCredential.isConditionalMediationAvailable = async () => false
  })
}

async function registerPasskeyAndSignOut(
  page: Page,
): Promise<E2EAuthUser> {
  const user = createUniqueUser('auth-passkey')

  await seedCookieConsent(page)
  await signUpByApi(page, user)
  await recordLegalConsentByApi(page)
  await addVirtualAuthenticator(page)

  await page.goto('/profile/security')
  await waitForHydration(page)
  await expect(page.getByTestId('passkeys-add')).toBeVisible()
  await page.getByTestId('passkeys-add').click()
  await page.getByTestId('passkeys-add-submit').click()
  await expect(page.getByTestId('passkey-row')).toHaveCount(1)

  await page.goto('/chats/new')
  await waitForHydration(page)
  await signOutByUi(page)
  await waitForHydration(page)

  return user
}

test.describe('Sign In with a passkey', () => {
  test.beforeEach(({ browserName }) => {
    test.skip(
      browserName !== 'chromium',
      'The virtual authenticator needs the Chromium DevTools protocol',
    )
  })

  test('registers a passkey on the Security page and signs in with it', async ({
    page,
  }) => {
    test.setTimeout(45_000)

    await disableConditionalMediation(page)

    const user = await registerPasskeyAndSignOut(page)

    await expect(page.getByTestId('signin-passkey')).toBeEnabled()
    await page.getByTestId('signin-passkey').click()
    await page.waitForURL('/chats/new')
    await expectSessionUser(page, user.email)
  })

  test('signs in with a registered passkey through autofill', async ({
    page,
  }) => {
    test.setTimeout(45_000)

    const user = await registerPasskeyAndSignOut(page)

    await page.waitForURL('/chats/new')
    await expectSessionUser(page, user.email)
  })
})
