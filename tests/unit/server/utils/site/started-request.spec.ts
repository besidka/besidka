import type {
  LanguageModelV4StreamPart,
  LanguageModelV4Usage,
} from '@ai-sdk/provider'
import { useRuntimeConfig } from '#app/nuxt'
import { APICallError } from '@ai-sdk/provider'
import { convertArrayToReadableStream, MockLanguageModelV4 } from 'ai/test'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { meterLanguageModel } from '~~/server/utils/keys/model-meter'
import { personalKeyScope } from '~~/server/utils/keys/resolver'

const mocks = vi.hoisted(() => ({
  reserve: vi.fn(),
  release: vi.fn(),
  settle: vi.fn(),
  stop: vi.fn(),
  recordKeyUsage: vi.fn(),
}))

vi.mock('~~/server/utils/site/spending', () => ({
  reserveSpending: mocks.reserve,
  releaseReservation: mocks.release,
  settleReservation: mocks.settle,
}))
vi.mock('~~/server/utils/site/offer-stop', () => ({
  stopSiteOffers: mocks.stop,
}))
vi.mock('~~/server/utils/keys/usage', () => ({
  recordKeyUsage: mocks.recordKeyUsage, recordKeyError: vi.fn(),
}))

const OFFER_ID = 9
const RESERVATION = { id: 41, offerId: OFFER_ID }
const params = {
  prompt: [{
    role: 'user' as const,
    content: [{ type: 'text' as const, text: 'Hello' }],
  }],
}

function createUsage(input: number, output: number): LanguageModelV4Usage {
  return {
    inputTokens: { total: input, noCache: input, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: output, text: output, reasoning: 0 },
  }
}

function finish(input = 1000, output = 100): LanguageModelV4StreamPart {
  return {
    type: 'finish',
    usage: createUsage(input, output),
    finishReason: { unified: 'stop', raw: 'stop' },
  }
}

const text: LanguageModelV4StreamPart = {
  type: 'text-delta', id: '1', delta: 'Hi there',
}

function createProviderError(statusCode: number, message = 'no') {
  return new APICallError({
    message,
    statusCode,
    responseBody: JSON.stringify({ error: { message } }),
    url: 'https://example.com',
    requestBodyValues: {},
  })
}

function meter(doStream: MockLanguageModelV4['doStream']) {
  const model = new MockLanguageModelV4({ doStream })

  return {
    model,
    metered: meterLanguageModel(model, {
      scope: { ...personalKeyScope(7), siteService: 'chat' },
      key: { provider: 'anthropic', owner: { type: 'site', id: OFFER_ID } },
      modelId: 'claude-haiku-5-5',
    }),
  }
}

async function run(parts: LanguageModelV4StreamPart[]) {
  const { metered, model } = meter(async () => ({
    stream: convertArrayToReadableStream(parts),
  }))
  const { stream } = await metered.doStream(params)
  const reader = stream.getReader()

  while (!(await reader.read()).done) {
    continue
  }

  return model
}

function getSettled() {
  expect(mocks.settle).toHaveBeenCalledOnce()
  expect(mocks.release).not.toHaveBeenCalled()

  const [, reservation, request] = mocks.settle.mock.calls[0]!

  expect(reservation).toEqual(RESERVATION)

  return request as { cost: number, isEstimated: boolean }
}

describe('a request on a key of the site', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.reserve.mockResolvedValue(RESERVATION.id)
    vi.stubGlobal('useDb', () => ({}))
    Object.assign(useRuntimeConfig(), { encryptionKey: 'made-up' })
  })

  it('reserves first, limits the answer and books the real cost', async () => {
    const model = await run([text, finish()])
    const [, reserved] = mocks.reserve.mock.calls[0]!

    expect(reserved).toMatchObject({
      offerId: OFFER_ID,
      feature: 'chat',
      provider: 'anthropic',
      model: 'claude-haiku-5-5',
    })
    expect(model.doStreamCalls[0]!.maxOutputTokens).toBe(16_000)
    expect(model.doStreamCalls[0]!.providerOptions).toMatchObject({
      anthropic: { metadata: { userId: expect.stringMatching(/^user_\w{40}$/) } },
    })

    const { cost, isEstimated } = getSettled()

    expect(isEstimated).toBe(false)
    expect(cost).toBeCloseTo(1000 * 0.1e-6 + 100 * 0.5e-6, 9)
    expect(cost).toBeLessThan(reserved.cost)
    expect(mocks.recordKeyUsage).not.toHaveBeenCalled()
  })

  it('sends nothing when a limit refuses it', async () => {
    const refusal = new Error('limit')
    const { metered, model } = meter(async () => {
      throw new Error('must not run')
    })

    mocks.reserve.mockRejectedValue(refusal)

    await expect(metered.doStream(params)).rejects.toBe(refusal)
    await expect(metered.doGenerate(params)).rejects.toBe(refusal)
    expect(model.doStreamCalls).toEqual([])
    expect(model.doGenerateCalls).toEqual([])
    expect(mocks.settle).not.toHaveBeenCalled()
    expect(mocks.release).not.toHaveBeenCalled()
  })

  it('costs nothing when the provider refuses it', async () => {
    const error = createProviderError(529)
    const { metered } = meter(async () => {
      throw error
    })

    await expect(metered.doStream(params)).rejects.toBe(error)
    expect(mocks.release).toHaveBeenCalledExactlyOnceWith({}, RESERVATION.id)
    expect(mocks.settle).not.toHaveBeenCalled()
    expect(mocks.stop).not.toHaveBeenCalled()
  })

  it('books a guess when nobody knows if the provider got it', async () => {
    const { metered } = meter(async () => {
      throw new TypeError('fetch failed')
    })

    await expect(metered.doStream(params)).rejects.toThrow('fetch failed')

    const { cost, isEstimated } = getSettled()

    expect(isEstimated).toBe(true)
    expect(cost).toBeGreaterThan(0)
  })

  it.each([
    ['no count', [text]],
    ['a count of zero for a text', [text, finish(0, 0)]],
    ['an error after a part', [text, { type: 'error', error: new Error('x') }]],
  ] as [string, LanguageModelV4StreamPart[]][])(
    'books a guess for an answer with %s',
    async (_name, parts) => {
      await run(parts)

      const { cost, isEstimated } = getSettled()

      expect(isEstimated).toBe(true)
      expect(cost).toBeGreaterThan(0)
    },
  )

  it('books an answer that the person stopped', async () => {
    const { metered } = meter(async () => ({
      stream: convertArrayToReadableStream([text, text, finish()]),
    }))
    const reader = (await metered.doStream(params)).stream.getReader()

    await reader.read()
    await reader.cancel()

    expect(getSettled().isEstimated).toBe(true)
  })

  it('stops the offers of a provider that does not bill the key', async () => {
    const { metered } = meter(async () => {
      throw createProviderError(400, 'Your credit balance is too low')
    })

    await expect(metered.doStream(params)).rejects.toThrow()
    expect(mocks.stop).toHaveBeenCalledExactlyOnceWith({}, {
      provider: 'anthropic', reason: 'billing',
    })
    expect(mocks.release).toHaveBeenCalledOnce()
  })
})
