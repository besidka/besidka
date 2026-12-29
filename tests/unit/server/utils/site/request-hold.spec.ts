import type { LanguageModelV4CallOptions } from '@ai-sdk/provider'
import type { HeldModel } from '~~/server/utils/site/request-hold'
import { describe, expect, it } from 'vitest'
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

function file(mediaType: string): Content {
  return [{
    type: 'file',
    mediaType,
    data: { type: 'data', data: new Uint8Array(50_000) },
  }]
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
