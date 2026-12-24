import type { LanguageModelUsage } from 'ai'
import type { ResearchPricePerMillion } from '#shared/types/research-custom.d'
import type {
  CustomResearchSelection,
} from '~~/server/utils/research/custom/types.d'
import { buildMessageUsage } from '~~/server/utils/ai/message-usage'
import {
  readOpenRouterCost,
  readVercelGatewayCost,
} from '~~/server/utils/gateways/index'

const TOKENS_PER_MILLION = 1_000_000

function getDirectCostUsd(
  selection: CustomResearchSelection,
  usage: LanguageModelUsage,
): number | null {
  const messageUsage = selection.providerId
    ? buildMessageUsage(usage, selection.modelId, selection.providerId)
    : undefined

  if (
    messageUsage?.inputCost === undefined
    || messageUsage.outputCost === undefined
  ) {
    return null
  }

  return messageUsage.inputCost + messageUsage.outputCost
}

/**
 * What one model request cost: the amount that the gateway billed, else the
 * catalog price with its cache rates, else the price saved with the budget.
 * `null` when none of them is known, never 0.
 */
export function getResearchRequestCostUsd(input: {
  selection: CustomResearchSelection
  usage: LanguageModelUsage
  providerMetadata: unknown
  pricePerMillion: ResearchPricePerMillion | null
}): number | null {
  const { selection, usage, providerMetadata, pricePerMillion } = input

  if (selection.gatewayId) {
    const billedUsd = readOpenRouterCost(providerMetadata)
      ?? readVercelGatewayCost(providerMetadata)

    if (billedUsd !== undefined) {
      return billedUsd
    }
  } else {
    const directUsd = getDirectCostUsd(selection, usage)

    if (directUsd !== null) {
      return directUsd
    }
  }

  if (
    !pricePerMillion
    || (usage.inputTokens === undefined && usage.outputTokens === undefined)
  ) {
    return null
  }

  return (
    (usage.inputTokens ?? 0) * pricePerMillion.input
    + (usage.outputTokens ?? 0) * pricePerMillion.output
  ) / TOKENS_PER_MILLION
}
