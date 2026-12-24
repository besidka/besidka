import type { LanguageModelV4StreamPart } from '@ai-sdk/provider'
import { MockLanguageModelV4 } from 'ai/test'
import { describe, expect, it, vi } from 'vitest'
import { generateResearchText } from '~~/server/utils/research/custom/generate'
import { createResearchTracker } from '~~/server/utils/research/custom/tracker'
import { createResearchJob } from '../../../../setup/helpers/research-run'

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
