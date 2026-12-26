import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { waitForHydration } from '../helpers/auth'

const EMAIL = 'early-input@example.com'
const PASSWORD = 'Early-Passw0rd!'

test.use({
  serviceWorkers: 'block',
  storageState: {
    cookies: [],
    origins: [],
  },
})

/**
 * Opens a page as a slow connection shows it: the server-rendered form is
 * there and its scripts are not. The returned function lets the scripts load.
 */
async function openBeforeScripts(
  page: Page,
  path: string,
): Promise<() => Promise<void>> {
  let releaseScripts: () => void = () => {}
  const released = new Promise<void>((resolve) => {
    releaseScripts = resolve
  })

  await page.route(/\/_nuxt\/.*\.m?js(\?|$)/, async (route) => {
    await released
    await route.continue()
  })
  await page.goto(path, { waitUntil: 'commit' })

  return async () => {
    expect(await page.evaluate(() => {
      const root = document.querySelector('#__nuxt') as any

      return Boolean(root?.__vue_app__)
    })).toBe(false)

    releaseScripts()
    await waitForHydration(page)
  }
}

/**
 * Answers an auth request with an error, so that the form stays on the page,
 * and returns the body that the page sent. The press is repeated because the
 * page sends nothing until the Turnstile widget is ready.
 */
async function captureAuthRequest(
  page: Page,
  endpoint: string,
  submit: () => Promise<void>,
): Promise<Record<string, unknown>> {
  await page.route(`**/api/auth/${endpoint}`, async (route) => {
    await route.fulfill({
      status: 400,
      contentType: 'application/json',
      body: JSON.stringify({ message: 'Stopped by the test' }),
    })
  })

  let body: Record<string, unknown> = {}

  await expect(async () => {
    const [request] = await Promise.all([
      page.waitForRequest(`**/api/auth/${endpoint}`, { timeout: 3_000 }),
      submit(),
    ])

    body = request.postDataJSON()
  }).toPass({ timeout: 20_000 })

  return body
}

const EARLY_FORMS = [
  {
    path: '/signin?next=/profile/keys',
    field: 'input[type="email"]',
    text: EMAIL,
  },
  {
    path: '/signup?next=/profile/keys',
    field: 'input[type="email"]',
    text: EMAIL,
  },
  {
    path: '/reset-password?source=early-input-test',
    field: 'input[type="email"]',
    text: EMAIL,
  },
  {
    path: '/new-password?token=early-input-test',
    field: 'input[type="password"] >> nth=0',
    text: PASSWORD,
  },
  {
    path: '/2fa?next=/profile/keys',
    field: 'input[autocomplete="one-time-code"]',
    text: '123456',
  },
]

test.describe('Submit before the page is interactive', () => {
  test.describe.configure({ timeout: 30_000 })

  for (const { path, field, text } of EARLY_FORMS) {
    test(`does not reload ${path.split('?')[0]}`, async ({ page }) => {
      const documentRequests: string[] = []

      page.on('request', (request) => {
        if (
          request.isNavigationRequest()
          && request.frame() === page.mainFrame()
        ) {
          documentRequests.push(request.url())
        }
      })

      const hydrate = await openBeforeScripts(page, path)
      const form = page.locator('form', { has: page.locator(field) })
      const input = form.locator(field)
      const submit = form.locator('button[type="submit"]')

      await expect(form.locator('[name]')).toHaveCount(0)
      await input.pressSequentially(text)
      await input.press('Enter')

      if (await submit.count()) {
        await submit.click()
      }

      await hydrate()
      await expect(input).toHaveValue(text)
      await expect(page).toHaveURL(path)
      expect(documentRequests).toHaveLength(1)
    })
  }
})

test.describe('Text entered before the page is interactive', () => {
  test.describe.configure({ timeout: 30_000 })

  test('stays on the sign-in page and is sent', async ({ page }) => {
    const hydrate = await openBeforeScripts(page, '/signin')
    const email = page.getByPlaceholder('example@example.com')
    const password = page.getByPlaceholder('Enter your password')
    const rememberMe = page.getByLabel('Remember me')

    await email.pressSequentially(EMAIL)
    await password.pressSequentially(PASSWORD)
    await rememberMe.uncheck()
    await hydrate()

    await expect(email).toHaveValue(EMAIL)
    await expect(password).toHaveValue(PASSWORD)
    await expect(rememberMe).not.toBeChecked()

    const body = await captureAuthRequest(page, 'sign-in/email', () => {
      return page.getByRole('button', { name: 'Sign in', exact: true }).click()
    })

    expect(body).toMatchObject({
      email: EMAIL,
      password: PASSWORD,
      rememberMe: false,
    })
  })

  test('stays when the person types on during the load', async ({ page }) => {
    const hydrate = await openBeforeScripts(page, '/signin')
    const email = page.getByPlaceholder('example@example.com')
    const splitAt = 5

    await email.pressSequentially(EMAIL.slice(0, splitAt))
    await hydrate()
    await expect(email).toBeFocused()
    await page.keyboard.type(EMAIL.slice(splitAt))

    await expect(email).toHaveValue(EMAIL)
  })

  test('stays on the sign-up page and is sent', async ({ page }) => {
    const hydrate = await openBeforeScripts(page, '/signup')
    const name = page.getByPlaceholder('John Doe')
    const email = page.getByPlaceholder('example@example.com')
    const password = page.getByPlaceholder('Enter your password')
    const confirmation = page.getByPlaceholder('Confirm your password')
    const terms = page.getByRole('checkbox', { name: /I am 18 or over/ })

    await name.pressSequentially('Early Person')
    await email.pressSequentially(EMAIL)
    await password.pressSequentially(PASSWORD)
    await confirmation.pressSequentially(PASSWORD)
    await terms.check()
    await hydrate()

    await expect(name).toHaveValue('Early Person')
    await expect(email).toHaveValue(EMAIL)
    await expect(password).toHaveValue(PASSWORD)
    await expect(confirmation).toHaveValue(PASSWORD)
    await expect(terms).toBeChecked()

    const body = await captureAuthRequest(page, 'sign-up/email', () => {
      return page.getByRole('button', { name: 'Sign up', exact: true }).click()
    })

    expect(body).toMatchObject({
      name: 'Early Person',
      email: EMAIL,
      password: PASSWORD,
    })
  })

  test('stays on the forgot password page and is sent', async ({ page }) => {
    const hydrate = await openBeforeScripts(page, '/reset-password')
    const email = page.getByPlaceholder('example@example.com')

    await email.pressSequentially(EMAIL)
    await hydrate()
    await expect(email).toHaveValue(EMAIL)

    const body = await captureAuthRequest(
      page,
      'request-password-reset',
      () => {
        return page.getByRole('button', {
          name: 'Send reset instructions',
        }).click()
      },
    )

    expect(body).toMatchObject({ email: EMAIL })
  })

  test('stays on the new password page and is sent', async ({ page }) => {
    const hydrate = await openBeforeScripts(
      page,
      '/new-password?token=early-input-test',
    )
    const passwords = page.locator('form input[type="password"]')

    await passwords.nth(0).pressSequentially(PASSWORD)
    await passwords.nth(1).pressSequentially(PASSWORD)
    await hydrate()
    await expect(page.getByRole('button', { name: 'Show password' }))
      .toBeEnabled()
    await expect(passwords.nth(0)).toHaveValue(PASSWORD)
    await expect(passwords.nth(1)).toHaveValue(PASSWORD)

    const body = await captureAuthRequest(page, 'reset-password', () => {
      return page.locator('form button[type="submit"]').click()
    })

    expect(body).toMatchObject({ newPassword: PASSWORD })
  })

  test('stays on the two-factor page and waits for the button', async ({
    page,
  }) => {
    const verifyRequests: string[] = []

    page.on('request', (request) => {
      if (request.url().includes('/two-factor/verify-totp')) {
        verifyRequests.push(request.url())
      }
    })

    const hydrate = await openBeforeScripts(page, '/2fa')
    const code = page.locator('input[autocomplete="one-time-code"]')
    const trustDevice = page.getByLabel('Trust this device for 30 days')
    const submit = page.getByTestId('two-factor-submit')

    await code.pressSequentially('123456')
    await trustDevice.check()
    await hydrate()

    await expect(code).toHaveValue('123456')
    await expect(trustDevice).toBeChecked()
    await expect(submit).toHaveJSProperty('tagName', 'BUTTON')
    expect(verifyRequests).toHaveLength(0)

    const body = await captureAuthRequest(
      page,
      'two-factor/verify-totp',
      () => submit.click(),
    )

    expect(body).toMatchObject({ code: '123456', trustDevice: true })
  })
})
