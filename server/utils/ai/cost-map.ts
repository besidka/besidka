import { providers } from '~~/providers'
import {
  utcDateToday,
  withActivePrice,
} from '#shared/utils/model-lifecycle'

interface ModelCost {
  input: number
  output: number
  cacheRead?: number
  cacheWrite?: number
}

/**
 * Parse a price string from providers/ data into a number of dollars.
 *
 * Accepted forms:
 *   '$0.25'        -> 0.25
 *   '$1,250.00'    -> 1250
 *   'from $2.00'   -> 2 (we treat ranged pricing as the floor)
 *   ''             -> NaN
 *
 * Returns NaN when the string is not parseable so callers can skip it.
 */
function parsePrice(value: string): number {
  if (!value) {
    return Number.NaN
  }

  const match = value.match(/\$?\s*([0-9]+(?:[.,][0-9]+)*)/)

  if (!match || !match[1]) {
    return Number.NaN
  }

  return Number(match[1].replace(/,/g, ''))
}

let cached: { day: string, map: Record<string, ModelCost> } | undefined

function findLongestPrefixMatch(
  modelId: string,
  target: Record<string, ModelCost>,
): ModelCost | undefined {
  let bestKey = ''
  let bestValue: ModelCost | undefined

  for (const key of Object.keys(target)) {
    if (
      modelId.startsWith(key + '-')
      && key.length > bestKey.length
    ) {
      bestKey = key
      bestValue = target[key]
    }
  }

  return bestValue
}

/**
 * Build the cost map consumed by `computeModelCost()` in the chat stream
 * handler. Keys are model IDs; values are dollars per 1,000,000 tokens.
 *
 * The map is computed once per worker instance and UTC day, with the price
 * that applies that day (`withActivePrice()`), so a dated price change
 * bills from its first day without a deploy. It is wrapped in a Proxy
 * that falls back to a longest-prefix match when no exact key exists, so
 * provider-versioned model IDs (e.g. "gpt-5.4-nano-2026-03-17",
 * "gemini-3-flash-preview-09-2025") resolve to the correct base entry
 * without fragile per-provider regex patterns.
 *
 * The prefix match is a pure string comparison, so it cannot tell an
 * image-generation model apart from a same-prefixed text model (e.g.
 * "gemini-2.5-flash-image" starts with "gemini-2.5-flash-"). Every lookup
 * that misses the exact-key map is resolved through `getModel()` first: an
 * image-generation model always returns `undefined` there instead of
 * falling through to the prefix match, since image models are priced
 * per-image and have no per-token cost in this map.
 */
export function getModelCostMap(): Record<string, ModelCost> {
  const day = utcDateToday()

  if (cached?.day === day) {
    return cached.map
  }

  const result: Record<string, ModelCost> = {}

  for (const provider of providers) {
    for (const catalogModel of provider.models) {
      const model = withActivePrice(catalogModel)

      if (!model.price || model.price.tokens !== 1_000_000) {
        continue
      }

      const input = parsePrice(model.price.input)
      const output = parsePrice(model.price.output)

      if (Number.isNaN(input) || Number.isNaN(output)) {
        continue
      }

      result[model.id] = {
        input,
        output,
        ...(model.price.cacheRead === undefined
          ? {}
          : { cacheRead: model.price.cacheRead }),
        ...(model.price.cacheWrite === undefined
          ? {}
          : { cacheWrite: model.price.cacheWrite }),
      }
    }
  }

  const map = new Proxy(result, {
    get(target, prop) {
      if (typeof prop !== 'string') {
        return Reflect.get(target, prop)
      }

      if (prop in target) {
        return target[prop]
      }

      const { model } = getModel(prop)

      if (isImageGenerationModel(model)) {
        return undefined
      }

      return findLongestPrefixMatch(prop, target)
    },
  })

  cached = { day, map }

  return map
}
