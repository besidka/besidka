import type { Browser, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { openGrantedMember } from '../helpers/skills'

const ANSWER = 'The **answer** is here.'
const MODEL_ID = 'gpt-realtime-2.1-mini'

test.use({ storageState: { cookies: [], origins: [] } })

test.describe.configure({ timeout: 50_000 })

/** A WAV file with `seconds` of silence: 8 kHz, one channel, 16 bits. */
function createSilentWav(seconds: number): Buffer {
  const size = seconds * 16_000
  const wav = Buffer.alloc(44 + size)

  wav.write('RIFF', 0)
  wav.writeUInt32LE(36 + size, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(8_000, 24)
  wav.writeUInt32LE(16_000, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(size, 40)

  return wav
}

/**
 * A member with the feature, an OpenAI key and one answered chat. The answer
 * and the sound are mocked, so nothing leaves the test.
 */
async function openReader(browser: Browser): Promise<{
  page: Page
  requests: Record<string, any>[]
}> {
  const page = await openGrantedMember(browser, 'e2e-read', ['read-aloud'])
  const requests: Record<string, any>[] = []

  await page.route('**/api/v1/profiles/keys', async (route) => {
    await route.fulfill({
      json: { keys: [{ provider: 'openai', hasKey: true }] },
    })
  })
  await page.route(
    url => /^\/api\/v1\/chats\/[0-9A-Z]{26}$/.test(url.pathname),
    async (route) => {
      if (route.request().method() !== 'POST') {
        await route.fallback()

        return
      }

      await route.fulfill({
        status: 200,
        headers: {
          'content-type': 'text/event-stream',
          'x-vercel-ai-ui-message-stream': 'v1',
        },
        body: [
          { type: 'start', messageId: 'answer-1' },
          { type: 'start-step' },
          { type: 'text-start', id: 'text-1' },
          { type: 'text-delta', id: 'text-1', delta: ANSWER },
          { type: 'text-end', id: 'text-1' },
          { type: 'finish-step' },
          { type: 'finish' },
        ].map(chunk => `data: ${JSON.stringify(chunk)}\n\n`)
          .concat('data: [DONE]\n\n')
          .join(''),
      })
    },
  )
  await page.route('**/api/v1/read-aloud/speech', async (route) => {
    requests.push(route.request().postDataJSON())

    await route.fulfill({
      status: 200,
      contentType: 'audio/wav',
      headers: {
        'x-read-aloud-pieces': '1',
        'x-read-aloud-usage': JSON.stringify({
          model: MODEL_ID,
          route: 'openai',
          characters: 19,
          seconds: 20,
          requests: 1,
          cost: 0.0021,
        }),
      },
      body: createSilentWav(20),
    })
  })

  const created = await page.request.put('/api/v1/chats/new', {
    data: {
      parts: [{ type: 'text', text: 'What is the answer?' }],
      tools: [],
    },
  })

  await page.goto(`/chats/${(await created.json()).slug}`)
  await expect(page.getByText('The answer is here.')).toBeVisible()

  return { page, requests }
}

async function pressReadAloud(page: Page): Promise<void> {
  await page.getByText('The answer is here.').click({ button: 'right' })
  await page.getByTestId('message-menu-read-aloud').click()
}

test('a reply is read after the notice, pauses, stops and shows its cost',
  async ({ browser }) => {
    const { page, requests } = await openReader(browser)

    await pressReadAloud(page)
    await expect(page.getByTestId('read-aloud-notice'))
      .toContainText('goes to OpenAI with your own key')
    expect(requests).toHaveLength(0)

    await page.getByTestId('read-aloud-notice-start').click()
    await expect(page.getByTestId('read-aloud-player'))
      .toContainText('Reading aloud')
    expect(requests).toEqual([expect.objectContaining({
      messageId: 'answer-1',
      piece: 0,
      model: MODEL_ID,
    })])

    await page.getByTestId('read-aloud-toggle').click()
    await expect(page.getByTestId('read-aloud-player'))
      .toContainText('Paused')
    await page.getByTestId('read-aloud-toggle').click()
    await expect(page.getByTestId('read-aloud-player'))
      .toContainText('Reading aloud')

    await page.getByTestId('read-aloud-stop').click()
    await expect(page.getByTestId('read-aloud-player')).toBeHidden()

    await page.getByText('The answer is here.').click({ button: 'right' })
    await expect(page.getByTestId('message-menu-read-aloud-cost'))
      .toBeVisible()
    await page.getByTestId('message-menu-read-aloud').click()
    await expect(page.getByTestId('read-aloud-player')).toBeVisible()
    await expect(page.getByTestId('read-aloud-notice')).toBeHidden()
    expect(requests).toHaveLength(1)

    await page.context().close()
  })
