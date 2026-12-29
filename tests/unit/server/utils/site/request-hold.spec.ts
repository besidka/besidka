import type { LanguageModelV4CallOptions } from '@ai-sdk/provider'
import type { HeldModel } from '~~/server/utils/site/request-hold'
import { createOpenAI } from '@ai-sdk/openai'
import { describe, expect, it, vi } from 'vitest'
import { personalKeyScope } from '~~/server/utils/keys/resolver'
import { holdRequest } from '~~/server/utils/site/request-hold'

const HAIKU: HeldModel = { modelId: 'claude-haiku-5-5', provider: 'anthropic' }
const OLD_HAIKU: HeldModel = {
  modelId: 'claude-haiku-4-5', provider: 'anthropic',
}

type Content = Extract<
  LanguageModelV4CallOptions['prompt'][number],
  { role: 'user' }
>['content']

function hold(
  content: string | Content,
  options: Partial<LanguageModelV4CallOptions> = {},
  model: HeldModel = HAIKU,
) {
  return holdRequest(personalKeyScope(1), model, {
    prompt: [{
      role: 'user',
      content: typeof content === 'string'
        ? [{ type: 'text', text: content }]
        : content,
    }],
    ...options,
  })
}

function file(
  mediaType: string,
  data: Uint8Array | string = new Uint8Array(50_000),
): Content {
  return [{ type: 'file', mediaType, data: { type: 'data', data } }]
}

function createWebP(flags: number): Uint8Array {
  const image = new Uint8Array(50)

  image.set(new TextEncoder().encode('RIFF....WEBPVP8X....'))
  image[20] = flags

  return image
}

async function readOpenAIBody(params: LanguageModelV4CallOptions) {
  const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
    return Response.json({ sent: init?.body }, { status: 400 })
  })
  const model = createOpenAI({ apiKey: 'made-up', fetch })
    .responses('gpt-5.6-luna')

  await expect(model.doGenerate(params)).rejects.toThrow()

  return JSON.parse(String(fetch.mock.calls[0]?.[1]?.body))
}

describe('holdRequest', () => {
  it('counts a token for each byte and the longest answer', () => {
    const { cost } = hold('x'.repeat(10_000))

    expect(cost).toBeGreaterThan(10_000 * 0.125e-6 + 16_000 * 0.5e-6)
    expect(cost).toBeLessThan(12_000 * 0.125e-6 + 16_000 * 0.5e-6)
    expect(hold('ж'.repeat(10_000)).cost).toBeGreaterThan(cost)
  })

  it('counts the tools and the shape of the answer too', () => {
    const { cost } = hold('Hi')
    const schema = { type: 'object', description: 'y'.repeat(9000) } as const

    expect(hold('Hi', {
      tools: [{ type: 'function', name: 'tool', inputSchema: schema }],
    }).cost - cost).toBeGreaterThan(9000 * 0.12e-6)
    expect(hold('Hi', { responseFormat: { type: 'json', schema } }).cost - cost)
      .toBeGreaterThan(9000 * 0.12e-6)
  })

  it('counts an image by its highest price, not by its bytes', () => {
    const difference = hold(file('image/png')).cost - hold('Hi').cost

    expect(difference).toBeCloseTo(12_000 * 0.125e-6, 5)
  })

  it.each([
    ['gpt-5.6-luna', 'openai', undefined, 12_000],
    ['gpt-4o-mini', 'openai', undefined, 48_169],
    ['openai/gpt-4o-mini', 'openrouter', 'openrouter', 48_169],
    ['openai/gpt-6.3-astra', 'openrouter', 'openrouter', 36_000],
    ['grok-4.3', 'xai', undefined, 36_000],
  ] as const)(
    'counts the most that an image takes on %s (%s)',
    (modelId, provider, gatewayId, tokens) => {
      const pricing = { input: '0.000001', output: '0.000001' }
      const model = { modelId, provider, gatewayId, pricing }
      const input = (content: string | Content) => {
        const { cost, getUnreportedCost } = hold(content, {}, model)

        return { cost, input: getUnreportedCost(0, 0) }
      }
      const price = (hold('x'.repeat(10_000), {}, model).cost
        - hold('Hi', {}, model).cost) / 9998

      expect((input(file('image/png')).input - input('Hi').input) / price)
        .toBeCloseTo(tokens, -3)
    },
  )

  it('sends no image to OpenAI in full, and stores nothing there', async () => {
    const image = file('image/png')[0] as Extract<
      Content[number],
      { type: 'file' }
    >
    const low = { ...image, providerOptions: { openai: { imageDetail: 'low' } } }
    const { params } = holdRequest(
      personalKeyScope(1),
      { modelId: 'gpt-5.6-luna', provider: 'openai' },
      {
        prompt: [
          { role: 'user', content: [{ type: 'text', text: 'Hi' }, image, low] },
          {
            role: 'assistant',
            content: [{
              type: 'tool-call', toolCallId: 'a', toolName: 'view', input: {},
            }],
          },
          {
            role: 'tool',
            content: [{
              type: 'tool-result',
              toolCallId: 'a',
              toolName: 'view',
              output: { type: 'content', value: [image] },
            }],
          },
        ],
        providerOptions: { openai: { reasoningEffort: 'low' } },
      },
    )
    const body = await readOpenAIBody(params)
    const details = JSON.stringify(body.input).match(/"detail":"\w+"/g)

    expect(details).toEqual([
      '"detail":"high"', '"detail":"low"', '"detail":"high"',
    ])
    expect(body).toMatchObject({
      store: false,
      include: ['reasoning.encrypted_content'],
      reasoning: { effort: 'low' },
      max_output_tokens: 16_000,
    })
    expect(hold(file('image/png')).params.providerOptions).toBeUndefined()
  })

  it('refuses a moving image only where it can become a video', () => {
    const still = createWebP(0)
    const moving = createWebP(2)
    const gateway: HeldModel = {
      modelId: 'vendor/model',
      provider: 'openrouter',
      gatewayId: 'openrouter',
      pricing: { input: '0.000001', output: '0.000001' },
    }
    const base64 = btoa(String.fromCharCode(...moving))

    expect(() => hold(file('image/webp', still), {}, gateway)).not.toThrow()
    expect(() => hold(file('image/webp', moving))).not.toThrow()

    for (const data of [moving, base64]) {
      expect(() => hold(file('image/webp', data), {}, gateway))
        .toThrow(expect.objectContaining({ status: 415 }))
    }
  })

  it.each(['application/pdf', 'audio/mpeg', 'video/mp4'])(
    'refuses a file whose price nobody knows: %s',
    (mediaType) => {
      expect(() => hold(file(mediaType))).toThrow(expect.objectContaining({
        code: 'free-access-too-long',
        message: 'A free model reads only text and images',
      }))
    },
  )

  it('refuses a request before the price of a long prompt', () => {
    expect(() => hold('x'.repeat(98_000))).not.toThrow()
    expect(() => hold('x'.repeat(100_000))).toThrow(expect.objectContaining({
      code: 'free-access-too-long', status: 413,
    }))
  })

  it('takes the higher price that starts below the limit of the input', () => {
    const model = { modelId: 'qwen3-vl-plus', provider: 'qwen' }
    const { cost } = hold('x'.repeat(40_000), {}, model)

    expect(cost).toBeGreaterThan(40_000 * 0.375e-6 + 16_000 * 2.4e-6)
  })

  it('refuses a model without one known price', () => {
    for (const pricing of [
      undefined,
      { input: '0.000001', output: '0.000001', variesByProvider: true as const },
    ]) {
      expect(() => hold('Hi', {}, {
        modelId: 'vendor/model',
        provider: 'openrouter',
        gatewayId: 'openrouter',
        pricing,
      })).toThrow(expect.objectContaining({ status: 503 }))
    }
  })

  it('limits the answer, and never makes a shorter limit longer', () => {
    expect(hold('Hi').params.maxOutputTokens).toBe(16_000)
    expect(hold('Hi', { maxOutputTokens: 60_000 }).params.maxOutputTokens)
      .toBe(16_000)
    expect(hold('Hi', { maxOutputTokens: 50 }).params.maxOutputTokens).toBe(50)
    expect(hold('Hi', { maxOutputTokens: 50 }).cost)
      .toBeLessThan(hold('Hi').cost)
  })

  it('puts reasoning on top of the answer inside the same limit', () => {
    const { params } = hold('Hi', { reasoning: 'high' }, OLD_HAIKU)

    expect(params.maxOutputTokens).toBe(8000)
    expect(params.providerOptions?.anthropic).toEqual({
      thinking: { type: 'enabled', budgetTokens: 8000 },
    })
    expect(hold('Hi', { reasoning: 'high' }).params)
      .toMatchObject({ maxOutputTokens: 16_000 })
    expect(hold('Hi', {}, OLD_HAIKU).params.providerOptions).toBeUndefined()
  })

  it('limits the reasoning of Qwen and keeps its other options', () => {
    const { params } = hold('Hi', {
      providerOptions: { qwen: { enable_thinking: true, other: 1 } },
    }, { modelId: 'qwen3.7-flash', provider: 'qwen' })

    expect(params.maxOutputTokens).toBe(8000)
    expect(params.providerOptions?.qwen).toEqual({
      enable_thinking: true, other: 1, thinking_budget: 8000,
    })
  })

  it('tells what the shortest message with the same tools holds', () => {
    const short = hold('Hi')
    const long = hold('x'.repeat(50_000))
    const withTools = hold('Hi', {
      tools: [{
        type: 'function',
        name: 'tool',
        inputSchema: { type: 'object', description: 'y'.repeat(20_000) },
      }],
    })

    expect(long.minimumCost).toBe(short.minimumCost)
    expect(short.minimumCost).toBeLessThan(short.cost)
    expect(short.minimumCost).toBeGreaterThan(16_000 * 0.5e-6)
    expect(withTools.minimumCost - short.minimumCost)
      .toBeGreaterThan(20_000 * 0.12e-6)
  })

  it('never counts more for a broken request than it held', () => {
    const { cost, getUnreportedCost } = hold('Hi')

    expect(getUnreportedCost(0, 0)).toBeLessThan(cost)
    expect(getUnreportedCost(100, 0)).toBeGreaterThan(getUnreportedCost(0, 0))
    expect(getUnreportedCost(0, 2)).toBeGreaterThan(getUnreportedCost(100, 0))
    expect(getUnreportedCost(1e9, 1e9)).toBeCloseTo(cost, 10)
  })
})
