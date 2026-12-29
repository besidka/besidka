import type {
  LanguageModelV4StreamPart,
  LanguageModelV4Usage,
} from '@ai-sdk/provider'
import { convertArrayToReadableStream, MockLanguageModelV4 } from 'ai/test'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { meterLanguageModel } from '~~/server/utils/keys/model-meter'
import { spaceKeyScope } from '~~/server/utils/keys/resolver'

const recordKeyUsage = vi.hoisted(() => vi.fn())
const recordKeyError = vi.hoisted(() => vi.fn())

vi.mock('~~/server/utils/keys/usage', () => ({
  recordKeyUsage, recordKeyError,
}))

const MODEL_ID = 'claude-haiku-5-5'
const scope = spaceKeyScope(7, 3, 'chat')
const organizationKey = {
  provider: 'anthropic' as const,
  owner: { type: 'organization' as const, id: 3 },
}
const params = {
  prompt: [{
    role: 'user' as const,
    content: [{ type: 'text' as const, text: 'x'.repeat(400) }],
  }],
}

const usage: LanguageModelV4Usage = {
  inputTokens: {
    total: 1_000_000, noCache: 1_000_000, cacheRead: 0, cacheWrite: 0,
  },
  outputTokens: { total: 1_000_000, text: 1_000_000, reasoning: 0 },
}

const finish: LanguageModelV4StreamPart = {
  type: 'finish',
  usage,
  finishReason: { unified: 'stop', raw: 'stop' },
}

function textDelta(delta: string): LanguageModelV4StreamPart {
  return { type: 'text-delta', id: '1', delta }
}

function createModel(parts: LanguageModelV4StreamPart[] = []) {
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: 'text', text: 'Hi' }],
      finishReason: { unified: 'stop', raw: 'stop' },
      usage,
      warnings: [],
    }),
    doStream: async () => ({ stream: convertArrayToReadableStream(parts) }),
  })
}

async function readAll(stream: ReadableStream<LanguageModelV4StreamPart>) {
  const parts: LanguageModelV4StreamPart[] = []

  for await (const part of stream as unknown as AsyncIterable<
    LanguageModelV4StreamPart
  >) {
    parts.push(part)
  }

  return parts
}

async function stream(
  parts: LanguageModelV4StreamPart[],
  input: Partial<Parameters<typeof meterLanguageModel>[1]> = {},
) {
  const model = meterLanguageModel(createModel(parts), {
    scope, key: organizationKey, modelId: MODEL_ID, ...input,
  })

  return (await model.doStream(params)).stream
}

describe('meterLanguageModel', () => {
  beforeEach(() => {
    recordKeyUsage.mockReset()
    recordKeyError.mockReset()
    vi.stubGlobal('useRuntimeConfig', () => ({ public: {} }))
  })

  it('returns the model as it is on a person\'s own key', () => {
    const model = createModel()

    expect(meterLanguageModel(model, {
      scope,
      key: { ...organizationKey, owner: { type: 'user', id: 7 } },
      modelId: MODEL_ID,
    })).toBe(model)
  })

  it('records an answer that came at once', async () => {
    const model = meterLanguageModel(createModel(), {
      scope, key: organizationKey, modelId: MODEL_ID, feature: 'titles',
    })

    await model.doGenerate(params)

    expect(recordKeyUsage).toHaveBeenCalledExactlyOnceWith({
      scope,
      feature: 'titles',
      provider: 'anthropic',
      model: MODEL_ID,
      ownerType: 'organization',
      cost: expect.any(Number),
      isEstimated: false,
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
    })
    expect(recordKeyUsage.mock.calls[0]![0].cost).toBeGreaterThan(0)
  })

  it('passes a stream on and records it once', async () => {
    const parts = [textDelta('Hello'), finish]

    expect(await readAll(await stream(parts))).toEqual(parts)
    expect(recordKeyUsage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ inputTokens: 1_000_000, isEstimated: false }),
    )
  })

  it('estimates an answer that was stopped', async () => {
    const reader = (await stream([
      textDelta('y'.repeat(80)), textDelta('z'), finish,
    ])).getReader()

    await reader.read()
    await reader.cancel()

    expect(recordKeyUsage).toHaveBeenCalledOnce()

    const [recorded] = recordKeyUsage.mock.calls[0]!

    expect(recorded.isEstimated).toBe(true)
    expect(recorded.inputTokens).toBe(100)
    expect(recorded.outputTokens).toBeGreaterThanOrEqual(20)
  })

  it('records one error and no usage without an answer', async () => {
    const error = new Error('no')

    await readAll(await stream([
      { type: 'error', error }, { type: 'error', error },
    ]))

    expect(recordKeyUsage).not.toHaveBeenCalled()
    expect(recordKeyError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ scope, ownerType: 'organization' }),
      error,
    )
  })

  it('takes the cost that a gateway reports', async () => {
    await readAll(await stream([{
      ...finish,
      providerMetadata: { openrouter: { usage: { cost: 0.42 } } },
    } as LanguageModelV4StreamPart], { gatewayId: 'openrouter' }))

    expect(recordKeyUsage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ cost: 0.42, isEstimated: false }),
    )
  })

  it.each([
    ['the catalog', { input: '0.000001', output: '0.000002' }, 3],
    ['the catalog of a free model', { input: '0', output: '0' }, 0],
    ['nobody', undefined, null],
  ])('does not take a reported 0 as free, asks %s', async (
    _source,
    pricing,
    cost,
  ) => {
    await readAll(await stream([{
      ...finish,
      providerMetadata: { gateway: { cost: '0' } },
    } as LanguageModelV4StreamPart], {
      gatewayId: 'vercel', modelId: 'unknown/model', pricing,
    }))

    expect(recordKeyUsage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ cost, isEstimated: true }),
    )
  })

  it('prices a gateway without a reported cost from its catalog', async () => {
    await readAll(await stream([finish], {
      gatewayId: 'cloudflare',
      pricing: { input: '0.000001', output: '0.000002' },
    }))

    expect(recordKeyUsage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ cost: 3, isEstimated: true }),
    )
  })

  it('counts the higher price of a long prompt', async () => {
    async function getCost(input: number): Promise<number> {
      recordKeyUsage.mockReset()
      await readAll(await stream([{
        ...finish,
        usage: {
          inputTokens: { total: input, noCache: input },
          outputTokens: { total: 1000, text: 1000 },
        },
      } as LanguageModelV4StreamPart]))

      return recordKeyUsage.mock.calls[0]![0].cost
    }

    expect(await getCost(90_000)).toBeCloseTo(0.009 + 0.0005, 9)
    expect(await getCost(100_000)).toBeCloseTo(0.05 + 0.0025, 9)
  })

  it('keeps a request with an unknown price', async () => {
    await readAll(await stream([finish], {
      gatewayId: 'cloudflare', modelId: 'unknown/model',
    }))

    expect(recordKeyUsage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ cost: null, inputTokens: 1_000_000 }),
    )
  })
})
