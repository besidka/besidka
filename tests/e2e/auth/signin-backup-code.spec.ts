import { expect, test } from '@playwright/test'
import { createUniqueUser, signIn } from '../helpers/auth'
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

test.describe('Sign In with a backup code', () => {
  test('signs in with a backup code and burns it', async ({ page }) => {
    test.setTimeout(45_000)

    const user = createUniqueUser('auth-2fa-backup')
    const { backupCodes } = await enableTwoFactorByApi(page, user)
    const [usedCode] = backupCodes

    expect(backupCodes.length).toBeGreaterThan(0)

    await signIn(page, user.email, user.password, { expectedUrl: '/2fa' })
    await enterTwoFactorCode(page, usedCode!, { backupCode: true })
    await page.waitForURL('/chats/new')
    await expectSessionUser(page, user.email)

    await page.context().clearCookies()
    await signIn(page, user.email, user.password, { expectedUrl: '/2fa' })

    const verifyResponsePromise = page.waitForResponse((response) => {
      return response.url().includes('/api/auth/two-factor/verify-backup-code')
    })

    await enterTwoFactorCode(page, usedCode!, { backupCode: true })

    const verifyResponse = await verifyResponsePromise
    const verifyBody = await verifyResponse.json() as { code?: string }

    expect(verifyResponse.ok()).toBe(false)
    expect(verifyResponse.status()).toBe(401)
    expect(verifyBody.code).toBe('INVALID_BACKUP_CODE')
    await expect(page).toHaveURL('/2fa')
    await expectNoSession(page)
  })
})
