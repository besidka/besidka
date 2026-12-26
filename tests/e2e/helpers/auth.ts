import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

const DEFAULT_PASSWORD = 'Password123!'
const BODY_SNIPPET_MAX_LENGTH = 400
const SIGN_UP_ATTEMPTS = 4
const SIGN_UP_RETRY_DELAY_MS = 250
const CONSENT_COOKIE_NAME = 'cookies_consent'
const ONE_YEAR_IN_SECONDS = 60 * 60 * 24 * 365
const SIGN_UP_ENDPOINTS = [
  '/api/auth/sign-up/email',
  '/api/auth/sign-up',
]
const SIGN_IN_ENDPOINTS = [
  '/api/auth/sign-in/email',
  '/api/auth/sign-in',
]

export interface E2EAuthUser {
  name: string
  email: string
  password: string
}

interface AuthRequestResult {
  endpoint: string
  status: number
  statusText: string
  location: string
  contentType: string
  bodySnippet: string
}

function getBodySnippet(body: string): string {
  const normalizedBody = body.trim().replace(/\s+/g, ' ')

  if (!normalizedBody.length) {
    return '[empty]'
  }

  if (normalizedBody.length <= BODY_SNIPPET_MAX_LENGTH) {
    return normalizedBody
  }

  return `${normalizedBody.slice(0, BODY_SNIPPET_MAX_LENGTH)}...`
}

function formatAuthRequestResult(result: AuthRequestResult): string {
  return [
    `endpoint=${result.endpoint}`,
    `status=${result.status} ${result.statusText}`,
    `location=${result.location}`,
    `content-type=${result.contentType}`,
    `body=${result.bodySnippet}`,
  ].join(', ')
}

async function typeInputValue(
  input: Locator,
  value: string,
): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    await input.click()
    await input.press('ControlOrMeta+a')
    await input.press('Backspace')
    await input.type(value)

    try {
      await expect(input).toHaveValue(value, { timeout: 1000 })

      return
    } catch (exception) {
      if (attempt === 2) {
        throw exception
      }
    }
  }
}

export function createUniqueEmail(prefix: string = 'e2e'): string {
  const suffix = `${Date.now()}-${Math.round(Math.random() * 100000)}`

  return `${prefix}-${suffix}@example.com`
}

export function createUniqueUser(prefix: string = 'e2e'): E2EAuthUser {
  return {
    name: 'E2E Test User',
    email: createUniqueEmail(prefix),
    password: DEFAULT_PASSWORD,
  }
}

export async function waitForHydration(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const root = document.querySelector('#__nuxt') as any

    return Boolean(root?.__vue_app__)
  })
}

function getAuthRequestOrigin(): string | undefined {
  const baseUrl = test.info().project.use.baseURL

  if (!baseUrl) {
    return undefined
  }

  return new URL(baseUrl).origin
}

export async function postAuthRequest(
  page: Page,
  endpoints: string[],
  payload: Record<string, unknown>,
): Promise<AuthRequestResult> {
  const results: AuthRequestResult[] = []
  const origin = getAuthRequestOrigin()
  const requestHeaders: Record<string, string> = {
    'x-captcha-response': 'XXXX.DUMMY.TOKEN.XXXX',
  }

  if (origin) {
    requestHeaders.Origin = origin
  }

  for (const endpoint of endpoints) {
    const response = await page.request.post(endpoint, {
      data: payload,
      headers: requestHeaders,
      failOnStatusCode: false,
    })
    const headers = response.headers()
    const location = headers.location ?? '[none]'
    const contentType = headers['content-type'] ?? '[none]'
    const body = await response.text()
    const result: AuthRequestResult = {
      endpoint,
      status: response.status(),
      statusText: response.statusText(),
      location,
      contentType,
      bodySnippet: getBodySnippet(body),
    }
    const isRedirectWithLocation = result.status >= 300
      && result.status < 400
      && result.location !== '[none]'

    results.push(result)

    if (response.ok() || isRedirectWithLocation) {
      return result
    }

    if (result.status === 404) {
      continue
    }
  }

  throw new Error([
    'Auth request failed for all candidate endpoints.',
    ...results.map((result, index) => {
      return `Attempt ${index + 1}: ${formatAuthRequestResult(result)}`
    }),
  ].join('\n'))
}

/**
 * Some specs write to the local D1 file with `wrangler d1 execute` while the
 * server runs. The local D1 does not wait for the lock of another process, so
 * a sign-up of the other lane at that moment fails with `SQLITE_BUSY`, which
 * Better Auth answers as `FAILED_TO_CREATE_USER`. The user was not created.
 */
export async function signUpByApi(
  page: Page,
  user: E2EAuthUser,
): Promise<AuthRequestResult> {
  const payload = {
    name: user.name,
    email: user.email,
    password: user.password,
    callbackURL: '/signin',
  }

  for (let attempt = 1; attempt < SIGN_UP_ATTEMPTS; attempt++) {
    try {
      return await postAuthRequest(page, SIGN_UP_ENDPOINTS, payload)
    } catch (exception) {
      if (!String(exception).includes('FAILED_TO_CREATE_USER')) {
        throw exception
      }

      await page.waitForTimeout(SIGN_UP_RETRY_DELAY_MS)
    }
  }

  return postAuthRequest(page, SIGN_UP_ENDPOINTS, payload)
}

export async function signInByApi(
  page: Page,
  email: string,
  password: string = DEFAULT_PASSWORD,
): Promise<AuthRequestResult> {
  return postAuthRequest(page, SIGN_IN_ENDPOINTS, {
    email,
    password,
    rememberMe: true,
    callbackURL: '/chats/new',
  })
}

export async function authenticateUserByApi(
  page: Page,
  user: E2EAuthUser,
  protectedPath: string = '/chats/new',
): Promise<void> {
  const authResults: string[] = []

  try {
    const signUpResult = await signUpByApi(page, user)

    authResults.push(
      `Sign-up: ${formatAuthRequestResult(signUpResult)}`,
    )
  } catch (exception) {
    authResults.push(
      `Sign-up error: ${
        exception instanceof Error
          ? exception.message
          : String(exception)
      }`,
    )
  }

  await page.goto(protectedPath)
  await waitForHydration(page)

  if (page.url().includes('/signin')) {
    try {
      const signInResult = await signInByApi(page, user.email, user.password)

      authResults.push(
        `Sign-in: ${formatAuthRequestResult(signInResult)}`,
      )
    } catch (exception) {
      authResults.push(
        `Sign-in error: ${
          exception instanceof Error
            ? exception.message
            : String(exception)
        }`,
      )
    }

    await page.goto(protectedPath)
    await waitForHydration(page)
  }

  if (page.url().includes('/signin')) {
    throw new Error([
      'Authentication by API did not result in an authenticated session.',
      `Current URL: ${page.url()}`,
      ...authResults,
    ].join('\n'))
  }

  await recordLegalConsentByApi(page)
}

/**
 * Gives the Terms, age and sensitive-information consent for the signed-in
 * user, with the version the server reports, so chat specs are not stopped
 * by the consent dialog before their first message.
 */
export async function recordLegalConsentByApi(page: Page): Promise<void> {
  const origin = getAuthRequestOrigin()
  const headers: Record<string, string> = origin ? { Origin: origin } : {}
  const stateResponse = await page.request.get('/api/v1/profiles/consent', {
    headers,
  })

  expect(stateResponse.ok()).toBe(true)

  const state = await stateResponse.json() as {
    currentVersion: string
    status: string
  }

  if (state.status === 'current') {
    return
  }

  const consentResponse = await page.request.post(
    '/api/v1/profiles/consent',
    {
      headers,
      data: {
        version: state.currentVersion,
        acceptTerms: true,
        confirmAge: true,
        sensitiveContentConsent: true,
      },
    },
  )

  expect(consentResponse.ok()).toBe(true)
}

export async function signIn(
  page: Page,
  email: string = 'test@example.com',
  password: string = DEFAULT_PASSWORD,
  options: { startPath?: string, expectedUrl?: string | RegExp } = {},
): Promise<void> {
  const { startPath = '/signin', expectedUrl = '/chats/new' } = options

  await page.goto(startPath)
  await waitForHydration(page)
  const form = page.locator('form')
  const emailInput = form.getByPlaceholder('example@example.com')
  const passwordInput = form.getByPlaceholder('Enter your password')
  const signInButton = form.getByRole('button', {
    name: 'Sign in',
    exact: true,
  })

  // A cold Vite dev server can emit a one-time optimize-deps HMR full-reload
  // that swaps the server-rendered form for a freshly-hydrating copy right
  // around this interaction. A click landing on that transient, un-hydrated
  // form finds no `@submit.prevent` bound yet, so the browser performs a
  // native GET submit to `/signin?` that never reaches the sign-in API and
  // leaves the page bouncing on /signin. Retry the fill + submit until it
  // takes effect on the settled, hydrated form. This is dev-only: a
  // production build ships no HMR or dependency pre-bundling. The 14s retry
  // budget exceeds the suite's default per-test timeout (10s, see
  // playwright.config.ts), so callers must raise their own via
  // test.setTimeout(20_000) or higher.
  await expect(async () => {
    await expect(emailInput).toBeEditable()
    await expect(passwordInput).toBeEditable()
    await expect(signInButton).toBeEnabled()
    await typeInputValue(emailInput, email)
    await typeInputValue(passwordInput, password)
    await expect(emailInput).toHaveValue(email)
    await expect(passwordInput).toHaveValue(password)

    await signInButton.click()
    await page.waitForURL(expectedUrl, { timeout: 4_000 })
  }).toPass({ timeout: 14_000 })
}

export async function signUp(
  page: Page,
  userData: E2EAuthUser,
): Promise<void> {
  await signUpByApi(page, userData)
}

export async function signOut(page: Page): Promise<void> {
  await page.click('button[aria-label="Sign out"]')
  await page.waitForURL('/signin')
}

export async function seedCookieConsent(page: Page): Promise<void> {
  await page.context().addCookies([{
    name: CONSENT_COOKIE_NAME,
    value: encodeURIComponent(JSON.stringify({
      v: 2,
      granted: ['necessary', 'preferences'],
      id: 'e2e-auth-matrix',
      date: '2026-01-01T00:00:00.000Z',
    })),
    domain: 'localhost',
    path: '/',
    expires: Math.floor(Date.now() / 1000) + ONE_YEAR_IN_SECONDS,
    httpOnly: false,
    secure: false,
    sameSite: 'Lax',
  }])
}

export async function signOutByUi(page: Page): Promise<void> {
  await page.getByTestId('sidebar').hover()
  await page.locator('summary[aria-label="User Menu"]').hover()

  const signOutButton = page.getByRole('button', {
    name: 'Sign out',
    exact: true,
  })

  await expect(signOutButton).toBeVisible()
  await signOutButton.click()
  await page.waitForURL('/signin')
}

export async function isSignedIn(page: Page): Promise<boolean> {
  const currentUrl = page.url()

  return !currentUrl.includes('/signin') && !currentUrl.includes('/signup')
}
