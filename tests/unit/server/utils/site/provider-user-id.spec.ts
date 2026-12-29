import type { LanguageModelV4CallOptions } from '@ai-sdk/provider'
import { useRuntimeConfig } from '#app/nuxt'
import { createAnthropic } from '@ai-sdk/anthropic'
import { createDeepSeek } from '@ai-sdk/deepseek'
import { createMoonshotAI } from '@ai-sdk/moonshotai'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { createXai } from '@ai-sdk/xai'
import { createOpenRouter } from '@openrouter/ai-sdk-provider'
import { createGateway } from 'ai'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  findUserByProviderUserId,
  isProviderUserId,
  withProviderUserId,
} from '~~/server/utils/site/provider-user-id'

const PARAMS: LanguageModelV4CallOptions = {
  prompt: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
  providerOptions: { openai: { store: false } },
  headers: { 'x-kept': 'yes' },
}

const send = vi.fn()
const settings = { apiKey: 'made-up', fetch: send as unknown as typeof fetch }

/** The same factories as in `server/utils/providers` and `gateways`. */
const MODELS = {
  'openai': () => createOpenAI(settings).responses('gpt-5.4-mini'),
  'anthropic': () => createAnthropic(settings)('claude-haiku-5-5'),
  'xai': () => createXai(settings).responses('grok-4'),
  'deepseek': () => createDeepSeek(settings)('deepseek-flash'),
  'moonshotai': () => createMoonshotAI(settings)('kimi-k2.5'),
  'openrouter': () => createOpenRouter(settings).chat('openai/gpt-6-luna'),
  'vercel-gateway': () => createGateway(settings)('openai/gpt-6-luna'),
  'cloudflare-gateway': () => createOpenAICompatible({
    ...settings, name: 'cloudflare', baseURL: 'https://example.com',
  })('openai/gpt-6-luna'),
}

type ProviderId = keyof typeof MODELS

async function readSent(provider: ProviderId, userId = 7) {
  send.mockReset()
  send.mockRejectedValue(new Error('stop here'))

  try {
    await MODELS[provider]().doGenerate(
      await withProviderUserId(provider, userId, PARAMS),
    )
  } catch {
    expect(send).toHaveBeenCalledOnce()
  }

  const [, init] = send.mock.calls[0]!
  const headers = new Headers(init.headers)

  return { body: JSON.parse(init.body), headers }
}

async function readOpenAIId(userId: number): Promise<string> {
  return (await readSent('openai', userId)).body.safety_identifier
}

describe('the name of a person at a provider', () => {
  beforeEach(() => {
    Object.assign(useRuntimeConfig(), { encryptionKey: 'made-up' })
  })

  it.each<[ProviderId, (sent: Awaited<ReturnType<typeof readSent>>) => string]>(
    [
      ['openai', ({ body }) => body.safety_identifier],
      ['anthropic', ({ body }) => body.metadata.user_id],
      ['xai', ({ body }) => body.safety_identifier],
      ['deepseek', ({ body }) => body.user_id],
      ['moonshotai', ({ body }) => body.safety_identifier],
      ['openrouter', ({ body }) => body.user],
      [
        'vercel-gateway',
        ({ body }) => body.providerOptions.gateway.safetyIdentifier,
      ],
      ['cloudflare-gateway', ({ headers }) => {
        return JSON.parse(headers.get('cf-aig-metadata')!).user_id
      }],
    ],
  )('reaches %s in the field of its own', async (provider, readId) => {
    const sent = await readSent(provider)

    expect(isProviderUserId(readId(sent))).toBe(true)
    expect(sent.headers.get('x-kept')).toBe('yes')
  })

  it('keeps the text out of an account that names the person', async () => {
    const { headers } = await readSent('cloudflare-gateway')
    const { body } = await readSent('xai')

    expect(headers.get('cf-aig-collect-log-payload')).toBe('false')
    expect(body.store).toBe(false)
  })

  it('keeps the other options of the request', async () => {
    expect((await withProviderUserId('openai', 7, PARAMS)).providerOptions)
      .toEqual({
        openai: { store: false, safetyIdentifier: expect.any(String) },
      })
  })

  it.each(['google', 'qwen', 'exa'])('sends nothing new to %s', async (id) => {
    expect(await withProviderUserId(id, 7, PARAMS)).toBe(PARAMS)
  })

  it('stays the same for a person and differs for everybody else',
    async () => {
      const ids = [
        await readOpenAIId(7),
        await readOpenAIId(8),
        (await readSent('anthropic')).body.metadata.user_id,
      ]

      expect(await readOpenAIId(7)).toBe(ids[0])
      expect(new Set(ids).size).toBe(3)
    })

  it('leads an admin back to the account while it exists', async () => {
    const id = await readOpenAIId(8)

    expect(await findUserByProviderUserId(id, [6, 7, 8, 9])).toBe(8)
    expect(await findUserByProviderUserId(id, [6, 7, 9])).toBeNull()
  })
})
