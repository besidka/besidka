import { expect, test } from '@playwright/test'
import { createUniqueUser, signIn } from '../helpers/auth'
import { generateTotp } from '../helpers/totp'
import {
  enableTwoFactorByApi,
  enterTwoFactorCode,
  expectNoSession,
  expectSessionUser,
} from '../helpers/two-factor'

test.use({
  storageState: {
    cookies: [],
    origins: [],
  },
})

test.describe('Sign In with two-factor authentication', () => {
  test('asks for a TOTP code after the password and signs in', async ({
    page,
  }) => {
    test.setTimeout(30_000)

    const user = createUniqueUser('auth-2fa-totp')
    const { secret } = await enableTwoFactorByApi(page, user)

    await signIn(page, user.email, user.password, { expectedUrl: '/2fa' })
    await expect(page.getByTestId('two-factor-code')).toBeVisible()

    await enterTwoFactorCode(page, generateTotp(secret))
    await page.waitForURL('/chats/new')
    await expectSessionUser(page, user.email)
  })

  test('refuses a wrong TOTP code on the server and stays signed out', async ({
    page,
  }) => {
    test.setTimeout(30_000)

    const wrongCode = '000000'
    const user = createUniqueUser('auth-2fa-wrong')
    const { secret } = await enableTwoFactorByApi(page, user)

    expect(generateTotp(secret)).not.toBe(wrongCode)

    await signIn(page, user.email, user.password, { expectedUrl: '/2fa' })

    const verifyResponsePromise = page.waitForResponse((response) => {
      return response.url().includes('/api/auth/two-factor/verify-totp')
    })

    await enterTwoFactorCode(page, wrongCode)

    const verifyResponse = await verifyResponsePromise
    const verifyBody = await verifyResponse.json() as { code?: string }

    expect(verifyResponse.ok()).toBe(false)
    expect(verifyResponse.status()).toBe(401)
    expect(verifyBody.code).toBe('INVALID_CODE')
    await expect(page).toHaveURL('/2fa')
    await expectNoSession(page)
  })
})
