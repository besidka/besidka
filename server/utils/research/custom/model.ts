import type { LanguageModel } from 'ai'
import type {
  DirectModelInstance,
} from '~~/server/utils/ai/resolve-cheapest-model'
import type {
  CustomResearchSelection,
} from '~~/server/utils/research/custom/types.d'
import type { MemoryModelLogger } from '~~/server/utils/memory/resolve-model'
import { getModel } from '#shared/utils/model'
import { instantiateMemoryModel } from '~~/server/utils/memory/resolve-model'
import { useQwenResponses } from '~~/server/utils/providers/qwen'
import {
  findGatewayCatalogModel,
  getCachedGatewayCatalog,
} from '~~/server/utils/gateways/catalog'

/** Every current chat model can write this much in one answer. */
const FALLBACK_OUTPUT_LIMIT = 8000

export interface ResearchModel {
  model: LanguageModel
  reasoning: DirectModelInstance['reasoning']
  providerOptions: DirectModelInstance['providerOptions']
  /** The most that this model can write in one answer. */
  outputLimit: number
}

async function resolveOutputLimit(
  selection: CustomResearchSelection,
): Promise<number> {
  const { gatewayId, modelId } = selection

  if (!gatewayId) {
    return getModel(modelId).model?.maxOutputTokens ?? FALLBACK_OUTPUT_LIMIT
  }

  if (gatewayId === 'cloudflare') {
    return FALLBACK_OUTPUT_LIMIT
  }

  try {
    const catalogModel = await findGatewayCatalogModel(() => {
      return getCachedGatewayCatalog(gatewayId)
    }, modelId)

    return catalogModel?.maxOutputTokens ?? FALLBACK_OUTPUT_LIMIT
  } catch {
    return FALLBACK_OUTPUT_LIMIT
  }
}

/**
 * The model that searches, when the provider can search only through another
 * API than the one of the chat. `null` for every other provider.
 */
export async function resolveNativeResearchModel(
  selection: CustomResearchSelection,
  userId: number,
): Promise<ResearchModel | null> {
  if (selection.providerId !== 'qwen') {
    return null
  }

  const [{ instance, providerOptions }, outputLimit] = await Promise.all([
    useQwenResponses(userId, selection.modelId),
    resolveOutputLimit(selection),
  ])

  return { model: instance, reasoning: undefined, providerOptions, outputLimit }
}

/**
 * Builds the model of a run on the user's own key, direct or through the
 * gateway that the user picked, and checks the consent for the transfer to
 * its provider again. None of the provider's own tools are on.
 */
export async function resolveResearchModel(
  selection: CustomResearchSelection,
  userId: number,
  logger?: MemoryModelLogger,
): Promise<ResearchModel> {
  const [instance, outputLimit] = await Promise.all([
    instantiateMemoryModel(
      {
        ...selection,
        scope: 'profile',
        source: 'chat',
        modelName: selection.modelId,
      },
      userId,
      logger,
    ),
    resolveOutputLimit(selection),
  ])

  return { ...instance, outputLimit }
}
