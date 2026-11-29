import { expect, test } from '@playwright/test'
import {
  createUniqueUser,
  seedCookieConsent,
  waitForHydration,
} from '../helpers/auth'
import { expectSessionUser } from '../helpers/two-factor'

test.use({
  storageState: {
    cookies: [],
    origins: [],
  },
})

test.describe('Sign Up', () => {
  test('creates an account through the form and lands signed in', async ({
    page,
  }) => {
    test.setTimeout(40_000)

    const user = {
      ...createUniqueUser('auth-signup'),
      name: 'Playwright Tester',
    }

    await seedCookieConsent(page)
    await page.goto('/signup')
    await waitForHydration(page)

    const form = page.locator('form')
    const nameInput = form.getByPlaceholder('John Doe')
    const emailInput = form.getByPlaceholder('example@example.com')
    const passwordInput = form.getByPlaceholder('Enter your password')
    const confirmationInput = form.getByPlaceholder('Confirm your password')
    const termsCheckbox = form.getByRole('checkbox')
    const submitButton = form.getByRole('button', {
      name: 'Sign up',
      exact: true,
    })

    await expect(async () => {
      await nameInput.fill(user.name)
      await emailInput.fill(user.email)
      await passwordInput.fill(user.password)
      await confirmationInput.fill(user.password)
      await termsCheckbox.check()

      await expect(nameInput).toHaveValue(user.name)
      await expect(emailInput).toHaveValue(user.email)
      await expect(passwordInput).toHaveValue(user.password)
      await expect(confirmationInput).toHaveValue(user.password)
      await expect(termsCheckbox).toBeChecked()

      await submitButton.click()
      await page.waitForURL('/chats/new', { timeout: 8_000 })
    }).toPass({ timeout: 30_000 })

    await expectSessionUser(page, user.email)
  })
})
