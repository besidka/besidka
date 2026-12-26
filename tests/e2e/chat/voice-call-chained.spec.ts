import { writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { openGrantedMember } from '../helpers/skills'
import { CALL_ID } from '../helpers/voice-call'

const FLAGS = ['voice-chat', 'voice-input', 'read-aloud']
const QUESTION = 'What is new in the app today?'
const SAMPLE_RATE = 16_000

/** A WAV file with a tone for `toneSeconds` and silence after it. */
function createWav(toneSeconds: number, silentSeconds: number): Buffer {
  const count = Math.round((toneSeconds + silentSeconds) * SAMPLE_RATE)
  const wav = Buffer.alloc(44 + count * 2)

  wav.write('RIFF', 0)
  wav.writeUInt32LE(36 + count * 2, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(SAMPLE_RATE, 24)
  wav.writeUInt32LE(SAMPLE_RATE * 2, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(count * 2, 40)

  for (let index = 0; index < toneSeconds * SAMPLE_RATE; index += 1) {
    const sample = Math.sin(2 * Math.PI * 220 * index / SAMPLE_RATE)

    wav.writeInt16LE(Math.round(sample * 12_000), 44 + index * 2)
  }

  return wav
}

/** The browser plays this file as the microphone: one "phrase", then quiet. */
const microphonePath = join(tmpdir(), `besidka-e2e-microphone-${process.pid}.wav`)

writeFileSync(microphonePath, createWav(1.2, 60))

test.use({
  storageState: { cookies: [], origins: [] },
  launchOptions: {
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-audio-capture=${microphonePath}`,
    ],
  },
})

test.describe.configure({ timeout: 50_000 })

/** Mocks every paid request. Returns what the app sent, by route. */
async function mockServices(page: Page) {
  const sent = {
    starts: [] as Record<string, any>[],
    phrases: [] as string[],
    questions: [] as Record<string, any>[],
    speeches: [] as Record<string, any>[],
    ends: [] as Record<string, any>[],
  }

  await page.route('**/api/v1/profiles/keys', async (route) => {
    await route.fulfill({
      json: { keys: [{ provider: 'openrouter', hasKey: true }] },
    })
  })
  await page.route('**/api/v1/voice-chat/calls', async (route) => {
    sent.starts.push(route.request().postDataJSON())
    await route.fulfill({
      json: {
        call: {
          id: CALL_ID,
          provider: 'chained',
          model: 'dictation-read-aloud',
          modelName: 'Dictation and read aloud',
          voice: 'eve',
          voiceName: 'Eve',
        },
        transport: { type: 'chained' },
        price: null,
        limits: { maxCallSeconds: 1_800, maxStandbySeconds: 300 },
      },
    })
  })
  await page.route(`**/api/v1/voice-chat/calls/${CALL_ID}/*`, async (route) => {
    const body = route.request().postDataJSON()

    if (route.request().url().endsWith('/speech')) {
      sent.speeches.push(body)
      await route.fulfill({
        contentType: 'audio/wav',
        headers: { 'x-read-aloud-usage': JSON.stringify({ cost: 0.02 }) },
        body: createWav(3, 0),
      })

      return
    }

    if (route.request().url().endsWith('/end')) {
      sent.ends.push(body)
    }

    await route.fulfill({
      json: { activeSeconds: 5, standbySeconds: 0, cost: 0.03 },
    })
  })
  await page.route('**/api/v1/voice-input/transcriptions', async (route) => {
    sent.phrases.push(route.request().postDataBuffer()!.toString('latin1'))
    await route.fulfill({
      json: { text: QUESTION, usage: { cost: 0.01 } },
    })
  })
  await page.route(
    url => /^\/api\/v1\/chats\/[0-9A-Z]{26}$/.test(url.pathname),
    async (route) => {
      if (route.request().method() !== 'POST') {
        await route.fallback()

        return
      }

      sent.questions.push(route.request().postDataJSON())
      await route.fulfill({
        headers: {
          'content-type': 'text/event-stream',
          'x-vercel-ai-ui-message-stream': 'v1',
        },
        body: [
          { type: 'start', messageId: 'answer-1' },
          { type: 'start-step' },
          { type: 'text-start', id: 'text-1' },
          {
            type: 'text-delta',
            id: 'text-1',
            delta: 'The **answer** is here.',
          },
          { type: 'text-end', id: 'text-1' },
          { type: 'finish-step' },
          { type: 'finish' },
        ].map(chunk => `data: ${JSON.stringify(chunk)}\n\n`)
          .concat('data: [DONE]\n\n')
          .join(''),
      })
    },
  )

  return sent
}

test('a voice chat runs on dictation and read aloud', async ({ browser }) => {
  const page = await openGrantedMember(browser, 'e2e-chained', FLAGS)

  for (const flag of FLAGS) {
    await page.request.post(`/api/v1/profiles/features/${flag}/opt-in`, {
      data: { optedIn: true },
    })
  }

  const saved = await page.request.patch('/api/v1/profiles/settings', {
    data: {
      voiceInput: { model: 'openrouter:openai/gpt-transcribe' },
      readAloud: { model: 'openrouter:x-ai/grok-voice-tts-1.0' },
      voiceChat: { model: 'dictation-read-aloud' },
    },
  })

  expect(saved.ok()).toBe(true)

  const sent = await mockServices(page)

  await page.goto('/chats/new')
  await page.getByTestId('voice-call-start-button').click()
  await expect(page.getByTestId('voice-call-notice'))
    .toContainText('Your voice goes to OpenRouter')
  expect(sent.starts).toHaveLength(0)

  await page.getByTestId('voice-call-notice-start').click()
  await expect(page.getByText('The answer is here.'))
    .toBeVisible({ timeout: 20_000 })
  await expect(page).toHaveURL(/\/chats\/[0-9A-Z]{26}$/)
  await expect.poll(() => sent.speeches).toEqual([{
    text: 'The answer is here.',
    model: 'openrouter:x-ai/grok-voice-tts-1.0',
  }])

  expect(sent.starts[0]).toMatchObject({
    model: 'dictation-read-aloud',
    transport: { type: 'chained' },
  })
  expect(sent.phrases).toHaveLength(1)
  expect(sent.phrases[0]).toContain(`"voiceCallId":"${CALL_ID}"`)
  expect(sent.questions).toEqual([
    expect.objectContaining({ voiceCallId: CALL_ID }),
  ])
  await expect(page.getByTestId('voice-call-details')).toContainText('$0.03')

  await page.getByTestId('voice-call-end').click()
  await expect(page.getByTestId('voice-call-bar')).toBeHidden()
  await expect.poll(() => sent.ends[0]?.reason).toBe('hangup')

  await page.context().close()
})
