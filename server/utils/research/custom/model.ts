import type { LanguageModel } from 'ai'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import type {
  DirectModelInstance,
} from '~~/server/utils/ai/resolve-cheapest-model'
import type {
  CustomResearchSelection,
} from '~~/server/utils/research/custom/types.d'
import type { MemoryModelLogger } from '~~/server/utils/memory/resolve-model'
import { getModel } from '#shared/utils/model'
import { limitReasoningLevel } from '#shared/utils/tool-switches'
import { loadScopeOffTools } from '~~/server/utils/organizations/policy'
import {
  getThinkingBudgetProvider,
  type ThinkingBudgetProvider,
} from '~~/server/utils/research/custom/reasoning'
import { instantiateMemoryModel } from '~~/server/utils/memory/resolve-model'
import { useQwenResponses } from '~~/server/utils/providers/qwen'
import {
  findGatewayCatalogModel,
  getCachedGatewayCatalog,
} from '~~/server/utils/gateways/catalog'
import type { KeyScope } from '~~/server/utils/keys/resolver'

/** Every current chat model can write this much in one answer. */
const FALLBACK_OUTPUT_LIMIT = 8000

export interface ResearchModel {
  model: LanguageModel
  reasoning: DirectModelInstance['reasoning']
  /** The level that the user chose, `off` for the lowest one. */
  reasoningLevel: ReasoningLevel
  /** Set when the model takes a number of tokens instead of a level. */
  thinkingBudgetProvider?: ThinkingBudgetProvider | null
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

/** A run that started on High goes on without it once High is off. */
async function limitToScope(
  level: ReasoningLevel,
  scope: KeyScope,
): Promise<ReasoningLevel> {
  return limitReasoningLevel(level, await loadScopeOffTools(scope))
}

/**
 * The model that searches, when the provider can search only through another
 * API than the one of the chat. `null` for every other provider.
 */
export async function resolveNativeResearchModel(
  selection: CustomResearchSelection,
  scope: KeyScope,
  requestedLevel: ReasoningLevel = 'off',
): Promise<ResearchModel | null> {
  if (selection.providerId !== 'qwen') {
    return null
  }

  const reasoningLevel = await limitToScope(requestedLevel, scope)
  const [{ instance, providerOptions }, outputLimit] = await Promise.all([
    useQwenResponses(scope, selection.modelId, reasoningLevel),
    resolveOutputLimit(selection),
  ])

  return {
    model: instance,
    reasoning: undefined,
    reasoningLevel,
    providerOptions,
    outputLimit,
  }
}

/**
 * Builds the model of a run on the user's own key, direct or through the
 * gateway that the user picked, and checks the consent for the transfer to
 * its provider again. None of the provider's own tools are on. Without a level
 * the model reasons as little as it can.
 */
export async function resolveResearchModel(
  selection: CustomResearchSelection,
  scope: KeyScope,
  logger?: MemoryModelLogger,
  { reasoning }: { reasoning?: ReasoningLevel } = {},
): Promise<ResearchModel> {
  const reasoningLevel = await limitToScope(reasoning ?? 'off', scope)
  const [instance, outputLimit] = await Promise.all([
    instantiateMemoryModel(
      {
        ...selection,
        scope: 'profile',
        source: 'chat',
        modelName: selection.modelId,
      },
      scope,
      logger,
      { reasoning: reasoning && reasoningLevel },
    ),
    resolveOutputLimit(selection),
  ])

  return {
    ...instance,
    reasoningLevel,
    thinkingBudgetProvider: getThinkingBudgetProvider(selection),
    outputLimit,
  }
}
