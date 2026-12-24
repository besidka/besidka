import type { LanguageModelUsage } from 'ai'
import { describe, expect, it } from 'vitest'
import {
  omitPromptCacheControl,
  withOmittedCacheWrites,
} from '../../../../server/utils/ai/prompt-cache-control'

const OTHER_MODEL_ID = 'claude-haiku-5-5'

describe('omitPromptCacheControl', () => {
  it('drops only the Anthropic cacheControl key', () => {
    const providerOptions = {
      anthropic: {
        cacheControl: { type: 'ephemeral' },
        sendReasoning: true,
      },
      openai: { store: false },
    }

    expect(omitPromptCacheControl(providerOptions, OTHER_MODEL_ID)).toEqual({
      anthropic: { sendReasoning: true },
      openai: { store: false },
    })
  })

  it('drops only the Vercel AI Gateway caching key', () => {
    const providerOptions = {
      gateway: { caching: 'auto', order: ['anthropic'] },
      openai: { store: false },
    }

    expect(omitPromptCacheControl(providerOptions, OTHER_MODEL_ID)).toEqual({
      gateway: { order: ['anthropic'] },
      openai: { store: false },
    })
  })

  it('drops only the OpenRouter cacheControl key', () => {
    const providerOptions = {
      openrouter: {
        cacheControl: { type: 'ephemeral' },
        extraBody: { user: 'abc' },
      },
    }

    expect(omitPromptCacheControl(providerOptions, OTHER_MODEL_ID)).toEqual({
      openrouter: { extraBody: { user: 'abc' } },
    })
  })

  it('drops every cache-write switch present in one call', () => {
    const providerOptions = {
      anthropic: { cacheControl: { type: 'ephemeral' } },
      gateway: { caching: 'auto' },
      openrouter: { cacheControl: { type: 'ephemeral' } },
    }

    expect(omitPromptCacheControl(providerOptions, OTHER_MODEL_ID)).toEqual({
      anthropic: {},
      gateway: {},
      openrouter: {},
    })
  })

  it('keeps the OpenAI promptCacheKey routing key', () => {
    const providerOptions = {
      openai: { promptCacheKey: 'chat-slug', reasoningSummary: 'detailed' },
    }

    expect(omitPromptCacheControl(providerOptions, OTHER_MODEL_ID))
      .toBe(providerOptions)
  })

  it('does not mutate the shared provider options', () => {
    const providerOptions = {
      anthropic: { cacheControl: { type: 'ephemeral' } },
      gateway: { caching: 'auto' },
      openrouter: { cacheControl: { type: 'ephemeral' } },
    }

    omitPromptCacheControl(providerOptions, OTHER_MODEL_ID)

    expect(providerOptions).toEqual({
      anthropic: { cacheControl: { type: 'ephemeral' } },
      gateway: { caching: 'auto' },
      openrouter: { cacheControl: { type: 'ephemeral' } },
    })
  })

  it('returns the options untouched when there is nothing to drop', () => {
    const withoutAnthropic = { google: { thinkingConfig: {} } }
    const withoutCacheControl = { anthropic: { sendReasoning: true } }

    expect(omitPromptCacheControl(withoutAnthropic, OTHER_MODEL_ID))
      .toBe(withoutAnthropic)
    expect(omitPromptCacheControl(withoutCacheControl, OTHER_MODEL_ID))
      .toBe(withoutCacheControl)
    expect(omitPromptCacheControl({}, OTHER_MODEL_ID)).toEqual({})
  })

  it.each([
    'gemini-4-carbon',
    'gemini-4-neon',
    'gemini-4-hydrogen',
    'gemini-4-argon',
    'gemini-helium',
  ])('turns cache writes off for %s', (modelId) => {
    const providerOptions = {
      google: { thinkingConfig: { includeThoughts: true } },
    }

    expect(omitPromptCacheControl(providerOptions, modelId)).toEqual({
      google: {
        thinkingConfig: { includeThoughts: true },
        cacheControl: { mode: 'OFF' },
      },
    })
    expect(providerOptions).toEqual({
      google: { thinkingConfig: { includeThoughts: true } },
    })
  })

  it('adds the Google options when the send has none', () => {
    expect(omitPromptCacheControl({}, 'gemini-4-neon')).toEqual({
      google: { cacheControl: { mode: 'OFF' } },
    })
  })

  it.each([
    'gemini-3.8-flash',
    'google/gemini-4-neon',
    'qwen3.8-flash',
    'unknown-model',
  ])('sends no Google opt-out for %s', (modelId) => {
    const providerOptions = { google: { thinkingConfig: {} } }

    expect(omitPromptCacheControl(providerOptions, modelId)).toBe(
      providerOptions,
    )
  })
})

describe('withOmittedCacheWrites', () => {
  function createUsage(
    inputTokens: number | undefined,
    cacheWriteTokens?: number,
  ): LanguageModelUsage {
    return {
      inputTokens,
      inputTokenDetails: {
        noCacheTokens: undefined,
        cacheReadTokens: 1_000,
        cacheWriteTokens,
      },
      outputTokens: 10,
      outputTokenDetails: {
        textTokens: undefined,
        reasoningTokens: undefined,
      },
      totalTokens: undefined,
    }
  }

  it('records that a Gemini 4 request wrote nothing', () => {
    const usage = withOmittedCacheWrites(createUsage(9_000), 'gemini-4-neon')

    expect(usage.inputTokenDetails).toEqual({
      noCacheTokens: undefined,
      cacheReadTokens: 1_000,
      cacheWriteTokens: 0,
    })
  })

  it.each([
    ['another model', createUsage(9_000), OTHER_MODEL_ID],
    ['a reported count', createUsage(9_000, 500), 'gemini-4-neon'],
    ['an incomplete usage', createUsage(undefined), 'gemini-4-neon'],
  ])('leaves %s as it is', (_, usage, modelId) => {
    expect(withOmittedCacheWrites(usage, modelId)).toBe(usage)
  })
})
