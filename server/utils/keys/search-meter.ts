import type { ExaSearchLevel } from '#shared/utils/exa-search-level'
import type { FormattedTools } from '~~/server/types/tools.d'
import type { KeyScope, ResolvedKey } from '~~/server/utils/keys/resolver'
import { DEFAULT_EXA_SEARCH_LEVEL } from '#shared/utils/exa-search-level'
import {
  resolveExternalSearchRates,
} from '~~/server/utils/ai/external-search-cost'
import { recordKeyError, recordKeyUsage } from '~~/server/utils/keys/usage'
import {
  resolveNativeSearchPrice,
} from '~~/server/utils/research/custom/native-price'

/** A search has no model, so the usage names the kind of request. */
export const SEARCH_USAGE_MODEL = 'search'

export interface MeterSearchToolsInput {
  scope: KeyScope
  key: Pick<ResolvedKey, 'provider' | 'owner'>
  exaSearchLevel?: ExaSearchLevel
}

interface SearchToolOutput {
  /** What Exa says that this search cost. */
  costDollars?: unknown
  /** False when DeepSeek found nothing and bills nothing. */
  billable?: unknown
}

function getSearchPrice(
  { exaSearchLevel, key }: MeterSearchToolsInput,
  output: SearchToolOutput,
): number | null {
  const config = useRuntimeConfig().public

  if (output.billable === false) {
    return 0
  }

  if (typeof output.costDollars === 'number') {
    return output.costDollars
  }

  if (key.provider === 'brave' || key.provider === 'exa') {
    const rates = resolveExternalSearchRates(config)

    return (key.provider === 'brave'
      ? rates.bravePerSearchUsd
      : rates.exaPerSearchUsdByLevel[
        exaSearchLevel ?? DEFAULT_EXA_SEARCH_LEVEL
      ]) ?? null
  }

  return key.provider === 'deepseek' || key.provider === 'moonshotai'
    ? resolveNativeSearchPrice(config, {
      providerId: key.provider,
      modelId: SEARCH_USAGE_MODEL,
    }).usd
    : null
}

/**
 * Counts the searches that Besidka itself sends on the key of an
 * organization (BES-765). A failed search costs nothing. The searches inside
 * an answer are counted with the model, see `model-meter.ts`.
 */
export function meterSearchTools(
  formatted: FormattedTools,
  input: MeterSearchToolsInput,
): FormattedTools {
  const { key, scope } = input

  if (key.owner.type !== 'organization' || !formatted.tools) {
    return formatted
  }

  const tools = Object.entries(formatted.tools).map(([name, searchTool]) => {
    return [name, {
      ...searchTool,
      execute: async (...parameters: unknown[]) => {
        const search = {
          scope,
          provider: key.provider,
          ownerType: key.owner.type,
          feature: 'web-search',
          model: SEARCH_USAGE_MODEL,
        } as const
        let output

        try {
          output = await searchTool.execute(...parameters)
        } catch (exception) {
          await recordKeyError(search, exception)

          throw exception
        }

        await recordKeyUsage({
          ...search,
          cost: getSearchPrice(input, output ?? {}),
        })

        return output
      },
    }]
  })

  return { ...formatted, tools: Object.fromEntries(tools) }
}
