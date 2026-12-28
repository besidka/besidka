import type { Page, Route } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { readComposerMetrics } from '../helpers/composer-metrics'
import { openGrantedMember } from '../helpers/skills'
import type { VoiceCallRequest } from '../helpers/voice-call'
import {
  askByVoice,
  CALL_ID,
  chatByVoice,
  mockVoiceCallRoutes,
  readSpokenTexts,
  sendVoiceEvent,
} from '../helpers/voice-call'

test.use({
  storageState: { cookies: [], origins: [] },
  launchOptions: {
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--disable-features=WebRtcHideLocalIpsWithMdns',
    ],
  },
})

test.describe.configure({ timeout: 50_000 })

function streamBody(chunks: Record<string, unknown>[]): string {
  return [
    ...chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`),
    'data: [DONE]\n\n',
  ].join('')
}

/** How far under the top of the messages a placed message may start. */
const TOP_ALIGNMENT_MAX = 160
const TALL_ANSWER_LINES = Array.from({ length: 30 }, (_item, index) => {
  return `Line ${index + 1} keeps the answer taller than the screen.`
}).join('\n\n')

async function expectLastUserMessageAtTop(page: Page): Promise<void> {
  await expect.poll(async () => {
    const { lastUserTop } = await readComposerMetrics(page)

    return lastUserTop >= 0 && lastUserTop <= TOP_ALIGNMENT_MAX
  }).toBe(true)
}

/** Answers every question of any chat, and returns what was sent. */
async function mockReplies(
  page: Page,
  textAfter: string = '',
): Promise<Record<string, any>[]> {
  const sent: Record<string, any>[] = []

  await page.route(
    url => /^\/api\/v1\/chats\/[0-9A-Z]{26}$/.test(url.pathname),
    async (route: Route) => {
      if (route.request().method() !== 'POST') {
        await route.fallback()

        return
      }

      sent.push(route.request().postDataJSON())

      const id = `voice-answer-${sent.length}`

      await route.fulfill({
        status: 200,
        headers: {
          'content-type': 'text/event-stream',
          'x-vercel-ai-ui-message-stream': 'v1',
        },
        body: streamBody([
          { type: 'start', messageId: id },
          { type: 'start-step' },
          { type: 'text-start', id: 'text-1' },
          {
            type: 'text-delta',
            id: 'text-1',
            delta: [
              `The **answer** number ${sent.length} is here.`,
              textAfter,
            ].join('\n\n').trim(),
          },
          { type: 'text-end', id: 'text-1' },
          { type: 'finish-step' },
          { type: 'finish' },
        ]),
      })
    },
  )

  return sent
}

async function openVoiceMember(
  browser: Parameters<typeof openGrantedMember>[0],
  textAfter: string = '',
): Promise<{
  page: Page
  requests: VoiceCallRequest[]
  sent: Record<string, any>[]
}> {
  const page = await openGrantedMember(browser, 'e2e-voice', ['voice-chat'])
  const optIn = await page.request.post(
    '/api/v1/profiles/features/voice-chat/opt-in',
    { data: { optedIn: true } },
  )

  expect(optIn.status()).toBe(200)

  await page.route('**/api/v1/profiles/keys', async (route) => {
    await route.fulfill({
      json: { keys: [{ provider: 'openai', hasKey: true }] },
    })
  })

  const requests = await mockVoiceCallRoutes(page)
  const sent = await mockReplies(page, textAfter)

  return { page, requests, sent }
}

async function startCall(page: Page): Promise<void> {
  await page.getByTestId('voice-call-start-button').click()
  await page.getByTestId('voice-call-notice-start').click()
  await expect(page.getByTestId('voice-call-label')).toHaveText('Listening')
}

test('a voice chat creates a chat, reads the answers and ends',
  async ({ browser }) => {
    const { page, requests, sent } = await openVoiceMember(browser)

    await page.goto('/chats/new')
    await page.getByTestId('voice-call-start-button').click()
    await expect(page.getByTestId('voice-call-notice'))
      .toContainText('Your voice goes to OpenAI with your own key')
    expect(requests).toHaveLength(0)

    await page.getByTestId('voice-call-notice-start').click()
    await expect(page.getByTestId('voice-call-label')).toHaveText('Listening')
    await expect(page.getByTestId('chat-input-textarea')).toBeHidden()

    await askByVoice(page, 'What is the first question?', 1_000)
    await expect(page).toHaveURL(/\/chats\/[0-9A-Z]{26}$/)
    await expect(page.getByText('The answer number 1 is here.')).toBeVisible()
    await expect.poll(() => readSpokenTexts(page))
      .toEqual(['The answer number 1 is here.'])
    expect(sent[0]).toMatchObject({ voiceCallId: CALL_ID })

    await askByVoice(page, 'And what is the second one?', 9_000)
    await expect(page.getByText('And what is the second one?')).toBeVisible()
    await expect.poll(async () => (await readSpokenTexts(page)).at(-1))
      .toBe('The answer number 2 is here.')
    expect(sent[1]).toMatchObject({ voiceCallId: CALL_ID })

    await page.getByTestId('voice-call-end').click()
    await expect(page.getByTestId('voice-call-bar')).toBeHidden()
    await expect(page.getByTestId('chat-input-textarea')).toBeVisible()
    await expect.poll(() => {
      return requests.find(request => request.route === 'end')?.body
    }).toEqual({ activeSeconds: 12, standbySeconds: 0, reason: 'hangup' })

    await page.context().close()
  })

test('small talk is saved, and mute, standby and a lost call show',
  async ({ browser }) => {
    const { page, requests } = await openVoiceMember(browser)
    const created = await page.request.put('/api/v1/chats/new', {
      data: {
        parts: [{ type: 'text', text: 'A question typed before' }],
        tools: [],
      },
    })

    await page.goto(`/chats/${(await created.json()).slug}`)
    await expect(page.getByText('The answer number 1 is here.')).toBeVisible()
    await startCall(page)

    await chatByVoice(page, {
      user: 'Hello there!',
      voice: 'Hi, how are you?',
      startMs: 1_000,
    })
    await askByVoice(page, 'What is next on the list?', 9_000)
    await expect(page.getByText('The answer number 2 is here.')).toBeVisible()
    expect(requests.find(request => request.route === 'turns')?.body.turns)
      .toEqual([expect.objectContaining({
        userText: 'Hello there!',
        assistantText: 'Hi, how are you?',
      })])
    await expect(page.getByText('Hi, how are you?')).toBeVisible()

    await expect(page.getByTestId('voice-call-label')).toHaveText('Listening')
    await page.getByTestId('voice-call-mute').click()
    await expect(page.getByTestId('voice-call-label')).toHaveText('Muted')
    await page.getByTestId('voice-call-mute').click()

    await sendVoiceEvent(page, { type: 'session.paused' })
    await expect(page.getByTestId('voice-call-label'))
      .toHaveText('Paused, speak to go on')

    await sendVoiceEvent(page, {
      type: 'session.closed',
      reason: 'expired',
      usage: { active_seconds: 30, paused_seconds: 4 },
    })
    await expect(page.getByTestId('voice-call-bar')).toBeHidden()
    await expect(page.getByTestId('voice-call-notice'))
      .toContainText('The voice service ended this chat')

    await page.context().close()
  })

test('the chat moves to small talk and to a question asked by voice',
  async ({ browser }) => {
    const { page } = await openVoiceMember(browser, TALL_ANSWER_LINES)
    const created = await page.request.put('/api/v1/chats/new', {
      data: {
        parts: [{ type: 'text', text: 'A question typed before' }],
        tools: [],
      },
    })

    await page.goto(`/chats/${(await created.json()).slug}`)
    await expect(page.getByText('The answer number 1 is here.')).toBeVisible()
    await page.getByTestId('scroll-to-bottom').click()
    await startCall(page)

    await chatByVoice(page, {
      user: 'Hello there!',
      voice: 'Hi, how are you?',
      startMs: 1_000,
    })
    await expect(page.getByText('Hi, how are you?')).toBeInViewport()
    await expectLastUserMessageAtTop(page)

    await askByVoice(page, 'What is next on the list?', 9_000)
    await expect(page.getByText('What is next on the list?'))
      .toBeInViewport()
    await expect(page.getByText('The answer number 2 is here.'))
      .toBeInViewport()
    await expectLastUserMessageAtTop(page)

    await page.context().close()
  })
