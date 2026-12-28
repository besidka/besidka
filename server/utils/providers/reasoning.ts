import type { Model } from '#shared/types/providers.d'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import type { OffTools } from '#shared/utils/tool-switches'
import {
  getReasoningCapability,
  resolveSupportedReasoningLevel,
} from '#shared/utils/reasoning'
import {
  NO_OFF_TOOLS,
  limitReasoningCapability,
  limitReasoningLevel,
} from '#shared/utils/tool-switches'

export function resolveReasoningLevelForModel(
  model: Model | null,
  requestedReasoning: ReasoningLevel,
  offTools: OffTools = NO_OFF_TOOLS,
): ReasoningLevel {
  return resolveSupportedReasoningLevel(
    limitReasoningLevel(requestedReasoning, offTools),
    limitReasoningCapability(getReasoningCapability(model), offTools),
  )
}

export function toReasoningEffort(
  reasoningLevel: ReasoningLevel,
): 'low' | 'medium' | 'high' | undefined {
  if (reasoningLevel === 'off') {
    return undefined
  }

  return reasoningLevel
}
