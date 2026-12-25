import type {
  CustomResearchSelection,
} from '~~/server/utils/research/custom/types.d'
import {
  getGoogleSearchBillingUnit,
} from '#shared/utils/google-search-billing-unit'
import {
  resolveGoogleSearchRates,
  type GoogleSearchCostConfig,
} from '~~/server/utils/ai/google-search-cost'
import {
  parsePerThousandRate,
  resolveWebSearchRates,
  type WebSearchCostConfig,
} from '~~/server/utils/ai/web-search-cost'

export interface NativeSearchPrice {
  /** `null` when the price is unknown. */
  usd: number | null
  /** Gemini 2.5 bills an answer once, however often it searched for it. */
  unit: 'search' | 'answer'
}

export interface NativeSearchCostConfig
  extends WebSearchCostConfig, GoogleSearchCostConfig {
  xaiWebSearchCostPerThousandCallsUsd?: string | number
  qwenWebSearchCostPerThousandCallsUsd?: string | number
  moonshotSearchCostPerThousandRequestsUsd?: string | number
}

function resolveGooglePrice(
  config: NativeSearchCostConfig,
  modelId: string,
): NativeSearchPrice {
  const rates = resolveGoogleSearchRates(config)

  return getGoogleSearchBillingUnit(modelId) === 'grounded-prompt'
    ? { usd: rates.perGroundedPromptUsd ?? null, unit: 'answer' }
    : { usd: rates.perQueryUsd ?? null, unit: 'search' }
}

/** What the provider of the model charges for its own web search. */
export function resolveNativeSearchPrice(
  config: NativeSearchCostConfig,
  selection: Pick<CustomResearchSelection, 'providerId' | 'modelId'>,
): NativeSearchPrice {
  const { modelId, providerId } = selection

  if (providerId === 'google') {
    return resolveGooglePrice(config, modelId)
  }

  const rates = resolveWebSearchRates(config)
  const usdByProvider: Record<string, number | undefined> = {
    anthropic: rates.anthropicPerSearchUsd,
    openai: rates.openaiPerCallUsd,
    deepseek: rates.deepseekPerSearchUsd,
    xai: parsePerThousandRate(config.xaiWebSearchCostPerThousandCallsUsd),
    qwen: parsePerThousandRate(config.qwenWebSearchCostPerThousandCallsUsd),
    moonshotai: parsePerThousandRate(
      config.moonshotSearchCostPerThousandRequestsUsd,
    ),
  }

  return { usd: usdByProvider[providerId ?? ''] ?? null, unit: 'search' }
}

/** The price of a number of searches inside one answer. */
export function getNativeSearchCostUsd(
  price: NativeSearchPrice,
  searches: number,
): number | null {
  if (price.usd === null) {
    return null
  }

  return price.usd * (price.unit === 'answer' ? Math.min(searches, 1) : searches)
}
