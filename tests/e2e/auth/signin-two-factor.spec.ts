import { expect, test } from '@playwright/test'
import { createUniqueUser, signIn } from '../helpers/auth'
import { generateTotp } from '../helpers/totp'
import {
  enableTwoFactorByApi,
  enterTwoFactorCode,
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

  test('rejects a wrong TOTP code and stays on the challenge', async ({
    page,
  }) => {
    test.setTimeout(30_000)

    const user = createUniqueUser('auth-2fa-wrong')
    const { secret } = await enableTwoFactorByApi(page, user)
    const acceptedCodes = [-1, 0, 1].map((windowOffset) => {
      return generateTotp(secret, Date.now() + windowOffset * 30_000)
    })
    const wrongCode = acceptedCodes.includes('000000') ? '000001' : '000000'

    await signIn(page, user.email, user.password, { expectedUrl: '/2fa' })
    await enterTwoFactorCode(page, wrongCode)

    await expect(page.getByTestId('two-factor-code').locator('input'))
      .toHaveValue('')
    await expect(page).toHaveURL('/2fa')
  })
})
