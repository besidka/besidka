import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import type { E2EAuthUser } from './auth'
import { signUpByApi } from './auth'
import { generateTotp, readTotpSecret } from './totp'

export interface EnabledTwoFactor {
  secret: string
  backupCodes: string[]
}

interface EnableTwoFactorResponse {
  totpURI: string
  backupCodes: string[]
}

interface SessionResponse {
  user?: { email?: string }
}

export const SERVER_SESSION_PATH
  = '/api/auth/get-session?disableCookieCache=true'

async function postAuthJson<ResponseBody>(
  page: Page,
  path: string,
  payload: Record<string, unknown>,
): Promise<ResponseBody> {
  const baseUrl = test.info().project.use.baseURL
  const headers: Record<string, string> = {
    'x-captcha-response': 'XXXX.DUMMY.TOKEN.XXXX',
  }

  if (baseUrl) {
    headers.Origin = new URL(baseUrl).origin
  }

  const response = await page.request.post(path, {
    data: payload,
    headers,
    failOnStatusCode: false,
  })

  expect(response.ok(), `${path} answered ${response.status()}`).toBe(true)

  return await response.json() as ResponseBody
}

export async function enableTwoFactorByApi(
  page: Page,
  user: E2EAuthUser,
): Promise<EnabledTwoFactor> {
  await signUpByApi(page, user)

  const enabled = await postAuthJson<EnableTwoFactorResponse>(
    page,
    '/api/auth/two-factor/enable',
    { password: user.password, method: 'totp' },
  )
  const secret = readTotpSecret(enabled.totpURI)

  await postAuthJson(page, '/api/auth/two-factor/verify-totp', {
    code: generateTotp(secret),
  })

  await page.context().clearCookies()

  return { secret, backupCodes: enabled.backupCodes }
}

export async function enterTwoFactorCode(
  page: Page,
  code: string,
  options: { backupCode?: boolean } = {},
): Promise<void> {
  const codeInput = page.getByTestId('two-factor-code').locator('input')

  if (options.backupCode) {
    await page.getByTestId('two-factor-toggle-backup-code').click()
  }

  await expect(codeInput).toBeEditable()
  await codeInput.fill(code)
}

export async function expectSessionUser(
  page: Page,
  email: string,
): Promise<void> {
  const response = await page.request.get(SERVER_SESSION_PATH)

  expect(response.ok()).toBe(true)

  const session = await response.json() as SessionResponse | null

  expect(session?.user?.email).toBe(email)
}

export async function expectNoSession(page: Page): Promise<void> {
  const response = await page.request.get(SERVER_SESSION_PATH)

  expect(response.ok()).toBe(true)
  expect(await response.json()).toBeNull()
}
