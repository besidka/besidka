import type {
  LanguageModelV4CallOptions,
  LanguageModelV4StreamPart,
} from '@ai-sdk/provider'
import { APICallError } from '@ai-sdk/provider'
import { MockLanguageModelV4 } from 'ai/test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { generateResearchText } from '~~/server/utils/research/custom/generate'
import { createResearchTracker } from '~~/server/utils/research/custom/tracker'
import {
  createResearchJob,
  createScriptedResearchModel,
} from '../../../../setup/helpers/research-run'

async function cutOff(
  doStream: (cut: () => void) => Promise<{
    stream: ReadableStream<LanguageModelV4StreamPart>
  }>,
) {
  const abortController = new AbortController()
  const tracker = createResearchTracker({
    job: createResearchJob(),
    abort: vi.fn(),
    save: async () => ({ isActive: true, stopRequested: false }),
  })
  const generation = await generateResearchText({
    model: {
      model: new MockLanguageModelV4({
        doStream: async () => await doStream(() => abortController.abort()),
      }),
      reasoning: undefined,
      reasoningLevel: 'off',
      providerOptions: {},
      outputLimit: 1000,
    },
    instructions: 'Answer.',
    prompt: 'Question',
    maxOutputTokens: 1000,
    tracker,
    signal: abortController.signal,
  })

  return { generation, usage: tracker.getProgress().usage }
}

function streamThenCut(parts: LanguageModelV4StreamPart[], cut: () => void) {
  return new ReadableStream<LanguageModelV4StreamPart>({
    start: (controller) => {
      parts.forEach(part => controller.enqueue(part))
      setTimeout(() => {
        cut()
        controller.error(new DOMException('Aborted', 'AbortError'))
      }, 10)
    },
  })
}

describe('a model request that is cut off', () => {
  it('has an unknown cost while the model still reasons', async () => {
    const { generation, usage } = await cutOff(async (cut) => {
      return {
        stream: streamThenCut([
          { type: 'stream-start', warnings: [] },
          { type: 'reasoning-start', id: '1' },
          { type: 'reasoning-delta', id: '1', delta: 'Hm' },
        ], cut),
      }
    })

    expect(generation).toMatchObject({ text: '', finishReason: null })
    expect(generation.error).toBeDefined()
    expect(usage.hasUnknownCost).toBe(true)
  })

  it('has an unknown cost before the provider answers', async () => {
    const { usage } = await cutOff(async (cut) => {
      cut()

      throw new DOMException('Aborted', 'AbortError')
    })

    expect(usage.hasUnknownCost).toBe(true)
  })

  it('costs nothing when the provider refuses it', async () => {
    const { usage } = await cutOff(async () => {
      throw new Error('Incorrect API key provided')
    })

    expect(usage.hasUnknownCost).toBe(false)
  })
})

describe('a model request that a small balance cannot cover', () => {
  async function send(input: {
    reasoningLevel: 'off' | 'high'
    statusCode?: number
    balanceTokens?: number
  }) {
    const { model } = createScriptedResearchModel(() => 'Answer')
    const scripted = model.model as MockLanguageModelV4
    const limits: Array<number | undefined> = []
    const tracker = createResearchTracker({
      job: createResearchJob(),
      abort: vi.fn(),
      save: async () => ({ isActive: true, stopRequested: false }),
    })
    const generation = await generateResearchText({
      model: {
        ...model,
        reasoningLevel: input.reasoningLevel,
        model: new MockLanguageModelV4({
          doStream: async (options) => {
            limits.push(options.maxOutputTokens)

            if (options.maxOutputTokens! > (input.balanceTokens ?? 0)) {
              throw new APICallError({
                message: 'This request requires more credits.',
                url: 'https://api.example',
                requestBodyValues: {},
                statusCode: input.statusCode ?? 402,
                isRetryable: false,
              })
            }

            return await scripted.doStream(options)
          },
        }),
      },
      instructions: 'Answer.',
      prompt: 'Question',
      maxOutputTokens: 3000,
      maxRateLimitWaitMs: 1000,
      tracker,
      signal: new AbortController().signal,
    })

    return { ...generation, limits, usage: tracker.getProgress().usage }
  }

  it('goes out once more without the room for the reasoning', async () => {
    const result = await send({ reasoningLevel: 'high', balanceTokens: 1500 })

    expect(result.limits).toEqual([3000, 1000])
    expect(result.text).toBe('Answer')
    expect(result.error).toBeUndefined()
    expect(result.usage.hasUnknownCost).toBe(false)
  })

  it('fails when even the answer costs too much', async () => {
    const result = await send({ reasoningLevel: 'high' })

    expect(result.limits).toEqual([3000, 1000])
    expect(result.error).toMatchObject({ statusCode: 402 })
  })

  it('is not repeated without extra room or for another error', async () => {
    const off = await send({ reasoningLevel: 'off' })
    const refused = await send({ reasoningLevel: 'high', statusCode: 400 })

    expect(off.limits).toEqual([3000])
    expect(refused.limits).toEqual([3000])
  })
})

describe('a model request that has to wait for its turn', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  function refuse(message: string) {
    return new APICallError({
      message,
      url: 'https://api.example',
      requestBodyValues: {},
      statusCode: 429,
      responseHeaders: { 'retry-after': '1' },
    })
  }

  async function countRequests(input: {
    message: string
    freeAfterMs: number
    maxRateLimitWaitMs?: number
    cancelAfterMs?: number
  }) {
    vi.useFakeTimers()

    const startedAt = Date.now()
    const abortController = new AbortController()
    const tracker = createResearchTracker({
      job: createResearchJob(),
      abort: vi.fn(),
      save: async () => ({ isActive: true, stopRequested: false }),
    })
    const { model } = createScriptedResearchModel(() => 'Answer')
    const scripted = model.model as MockLanguageModelV4
    const doStream = vi.fn(async (options: LanguageModelV4CallOptions) => {
      if (Date.now() - startedAt < input.freeAfterMs) {
        throw refuse(input.message)
      }

      return await scripted.doStream(options)
    })

    if (input.cancelAfterMs) {
      setTimeout(() => abortController.abort(), input.cancelAfterMs)
    }

    const generation = generateResearchText({
      model: { ...model, model: new MockLanguageModelV4({ doStream }) },
      instructions: 'Answer.',
      prompt: 'Question',
      maxOutputTokens: 1000,
      maxRateLimitWaitMs: input.maxRateLimitWaitMs,
      tracker,
      signal: abortController.signal,
    })

    await vi.runAllTimersAsync()

    return {
      ...await generation,
      requests: doStream.mock.calls.length,
      waitedMs: Date.now() - startedAt,
      usage: tracker.getProgress().usage,
    }
  }

  const concurrency = 'request reached organization Concurrency rate limit'

  it('goes out again until the other request is over', async () => {
    const result = await countRequests({
      message: concurrency,
      freeAfterMs: 90_000,
      maxRateLimitWaitMs: 120_000,
    })

    expect(result.text).toBe('Answer')
    expect(result.error).toBeUndefined()
    expect(result.usage.hasUnknownCost).toBe(false)
  })

  it('gives up when the limit stays', async () => {
    const result = await countRequests({
      message: concurrency,
      freeAfterMs: Infinity,
      maxRateLimitWaitMs: 120_000,
    })

    expect(result.error).toBeDefined()
    expect(result.waitedMs).toBeGreaterThan(90_000)
    expect(result.waitedMs).toBeLessThan(140_000)
    expect(result.usage.hasUnknownCost).toBe(false)
  })

  it('stops waiting when the run is canceled, and costs nothing', async () => {
    const result = await countRequests({
      message: concurrency,
      freeAfterMs: Infinity,
      maxRateLimitWaitMs: 120_000,
      cancelAfterMs: 1000,
    })

    expect(result.requests).toBe(1)
    expect(result.error).toBeDefined()
    expect(result.usage.hasUnknownCost).toBe(false)
  })

  it('does not wait for an account without money', async () => {
    const result = await countRequests({
      message: 'You exceeded your current quota, check your billing details.',
      freeAfterMs: Infinity,
      maxRateLimitWaitMs: 120_000,
    })

    expect(result.error).toBeDefined()
    expect(result.waitedMs).toBeLessThan(10_000)
  })

  it('does not wait long without the option', async () => {
    const result = await countRequests({
      message: concurrency,
      freeAfterMs: Infinity,
    })

    expect(result.requests).toBe(3)
    expect(result.waitedMs).toBeLessThan(10_000)
  })
})
