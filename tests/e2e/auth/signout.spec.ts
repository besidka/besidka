import type { APIRequestContext, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import {
  createUniqueUser,
  recordLegalConsentByApi,
  seedCookieConsent,
  signOutByUi,
  signUpByApi,
  waitForHydration,
} from '../helpers/auth'
import {
  expectNoSession,
  expectSessionUser,
  SERVER_SESSION_PATH,
} from '../helpers/two-factor'

const SESSION_TOKEN_COOKIE_SUFFIX = 'better-auth.session_token'

test.use({
  storageState: {
    cookies: [],
    origins: [],
  },
})

async function readSessionTokenCookie(page: Page): Promise<string> {
  const cookies = await page.context().cookies()
  const sessionTokenCookie = cookies.find((cookie) => {
    return cookie.name.endsWith(SESSION_TOKEN_COOKIE_SUFFIX)
  })

  expect(sessionTokenCookie, 'session token cookie').toBeDefined()

  return `${sessionTokenCookie!.name}=${sessionTokenCookie!.value}`
}

async function readServerSessionEmail(
  request: APIRequestContext,
  sessionTokenCookie: string,
): Promise<string | null> {
  const response = await request.get(SERVER_SESSION_PATH, {
    headers: { cookie: sessionTokenCookie },
  })

  expect(response.ok()).toBe(true)

  const session = await response.json() as { user?: { email?: string } } | null

  return session?.user?.email ?? null
}

test.describe('Sign Out', () => {
  test('revokes the session on the server and sends protected routes back to signin', async ({
    page,
    request,
  }) => {
    test.setTimeout(30_000)

    const user = createUniqueUser('auth-signout')

    await seedCookieConsent(page)
    await signUpByApi(page, user)
    await recordLegalConsentByApi(page)

    await page.goto('/chats/new')
    await waitForHydration(page)
    await expectSessionUser(page, user.email)

    const sessionTokenCookie = await readSessionTokenCookie(page)

    expect(await readServerSessionEmail(request, sessionTokenCookie))
      .toBe(user.email)

    await signOutByUi(page)
    await expectNoSession(page)

    expect(await readServerSessionEmail(request, sessionTokenCookie))
      .toBeNull()

    await page.goto('/chats/new')
    await page.waitForURL(/\/signin/)
    await expect(page.getByRole('button', {
      name: 'Sign in',
      exact: true,
    })).toBeVisible()
  })
})
