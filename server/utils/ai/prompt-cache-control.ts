import type { SharedV2ProviderOptions } from '@ai-sdk/provider'
import type { LanguageModelUsage } from 'ai'
import { getModel } from '#shared/utils/model'

const PROMPT_CACHE_CONTROL_KEYS: ReadonlyArray<{
  namespace: string
  key: string
}> = [
  { namespace: 'anthropic', key: 'cacheControl' },
  { namespace: 'gateway', key: 'caching' },
  { namespace: 'openrouter', key: 'cacheControl' },
]

const GOOGLE_CACHE_WRITES_OFF = { mode: 'OFF' } as const

/**
 * Whether Google bills the implicit cache writes of a model, today or from an
 * announced day. Read from the catalog price, so a new model needs no change
 * here. A gateway model id is never in the catalog and returns `false`.
 */
function hasPaidGoogleCacheWrites(modelId: string): boolean {
  const { model, provider } = getModel(modelId)

  if (!model || provider?.id !== 'google') {
    return false
  }

  return [
    model.price,
    ...(model.priceChanges ?? []).map(change => change.price),
  ].some(price => price.cacheWrite !== undefined)
}

/**
 * The Google option that stops the paid cache writes of a model, or
 * `undefined` for a model without them. Reads of an existing entry still
 * work.
 */
export function resolveGoogleCacheWriteOptOut(
  modelId: string,
): { google: { cacheControl: { mode: 'OFF' } } } | undefined {
  return hasPaidGoogleCacheWrites(modelId)
    ? { google: { cacheControl: GOOGLE_CACHE_WRITES_OFF } }
    : undefined
}

/**
 * Provider options for a request whose prompt no later request repeats, so a
 * paid cache write could never be read back: the tool-less continuations of a
 * chat send and the one-shot memory calls. The forced last step of a tool
 * loop is one too, but it gets only the Google opt-out, through
 * `prepareStep` (`createToolLoopPrepareStep()`).
 *
 * The explicit cache-write switches (direct Anthropic, Vercel AI Gateway,
 * OpenRouter) are dropped. Google writes on its own, so a Gemini model with
 * paid writes gets the opt-out instead; reads of an existing entry still
 * work. Every other provider option is kept, including routing keys such as
 * OpenAI's `promptCacheKey`. The input is never mutated.
 */
export function omitPromptCacheControl<
  Options extends SharedV2ProviderOptions,
>(
  providerOptions: Options,
  modelId: string,
): Options {
  let result: SharedV2ProviderOptions = providerOptions

  for (const { namespace, key } of PROMPT_CACHE_CONTROL_KEYS) {
    const namespaceOptions = result[namespace]

    if (!namespaceOptions || !(key in namespaceOptions)) {
      continue
    }

    result = {
      ...result,
      [namespace]: Object.fromEntries(
        Object.entries(namespaceOptions).filter(([optionKey]) => {
          return optionKey !== key
        }),
      ),
    }
  }

  const googleOptOut = resolveGoogleCacheWriteOptOut(modelId)

  if (googleOptOut) {
    result = {
      ...result,
      google: { ...result.google, ...googleOptOut.google },
    }
  }

  return result as Options
}

/**
 * Google never reports how many tokens it wrote to the cache, so the cost
 * code estimates them. A request that opted out wrote none: say so, and the
 * estimate skips it.
 */
export function withOmittedCacheWrites(
  usage: LanguageModelUsage,
  modelId: string,
): LanguageModelUsage {
  if (
    usage.inputTokens === undefined
    || usage.inputTokenDetails?.cacheWriteTokens !== undefined
    || !hasPaidGoogleCacheWrites(modelId)
  ) {
    return usage
  }

  return {
    ...usage,
    inputTokenDetails: { ...usage.inputTokenDetails, cacheWriteTokens: 0 },
  }
}
