import { expect, test } from '@playwright/test'
import { waitForHydration } from '../helpers/auth'
import { openGrantedMember } from '../helpers/skills'

const FLAGS = ['research.custom', 'research.custom.max'] as const
const TOPIC = 'mock: What drives the price of home batteries?'

const SEARCHES = [
  { search: 'Exa', keys: ['anthropic', 'exa'], member: 'e2e-research' },
  {
    search: 'Model\'s built-in search',
    keys: ['anthropic'],
    member: 'e2e-research-native',
  },
]

test.describe.configure({ timeout: 90_000 })

for (const { keys, member, search } of SEARCHES) {
  test(`a chat model researches a topic with ${search}`, async ({
    browser,
  }) => {
    const page = await openGrantedMember(browser, member, FLAGS)

    for (const flag of FLAGS) {
      const optedIn = await page.request.post(
        `/api/v1/profiles/features/${flag}/opt-in`,
        { data: { optedIn: true } },
      )

      expect(optedIn.ok()).toBe(true)
    }

    for (const provider of keys) {
      const saved = await page.request.post(
        `/api/v1/profiles/keys/${provider}`,
        { data: { apiKey: `e2e-${provider}-key` } },
      )

      expect(saved.ok()).toBe(true)
    }

    await page.addInitScript(() => {
      localStorage.setItem('model', 'claude-haiku-5-5')
    })
    await page.goto('/chats/new')
    await waitForHydration(page)
    await page.getByTestId('chat-input-tools-trigger').click()
    await page.getByTestId('tools-research-toggle').click()
    await expect(async () => {
      await page.getByTestId('research-preset-quick').check({ timeout: 1_000 })
    }).toPass()
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('chat-input-tile-deep-research'))
      .toContainText('60 sources')

    await page.locator('textarea').first().fill(TOPIC)
    await page.getByTestId('send-message').click()

    const skipQuestions = page.getByTestId('research-clarify-skip')
    const start = page.getByTestId('research-start-submit')

    await expect(skipQuestions.or(start)).toBeVisible({ timeout: 15_000 })

    if (await skipQuestions.isVisible()) {
      await skipQuestions.click()
    }

    await expect(page.getByTestId('research-start-estimate'))
      .toContainText('$')
    await expect(start).toContainText('up to $')
    await expect(page.getByTestId('research-start-form'))
      .toContainText(search)
    await expect(page).toHaveURL(/\/chats\/new$/)

    await start.click()

    await expect(page.getByTestId('research-meta'))
      .toBeVisible({ timeout: 60_000 })
    await expect(page.getByTestId('research-meta-custom'))
      .toContainText('source')
    await expect(page.getByText('Two mock sources agree on this fact'))
      .toBeVisible()
    await expect(page.getByTestId('chat-input-tile-deep-research'))
      .toHaveCount(0)

    await page.context().close()
  })
}
