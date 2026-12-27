import type { ModelSelection } from '#shared/types/model-selection.d'
import type { GatewayId } from '#shared/types/gateways.d'
import type { MessageUsage } from '#shared/types/message-usage.d'
import { getModel } from '#shared/utils/model'
import { isModelLegacy } from '#shared/utils/model-lifecycle'
import { resolveProviderMetaByKeyProviderId } from '#shared/utils/provider-meta'
import { isDeepResearchModel } from '#shared/utils/research'
import { getReplacementModelId } from '#shared/utils/replacement-model'

const GATEWAY_DEEP_RESEARCH_PATTERN: RegExp = /deep-research/i

interface SavedMessage {
  role: string
  usage?: MessageUsage | null
  voiceCallId?: string | null
}

function toModelSelection(
  usage: MessageUsage | null | undefined,
): ModelSelection | null {
  if (!usage?.model) {
    return null
  }

  const providerMeta = resolveProviderMetaByKeyProviderId(usage.provider)

  if (providerMeta?.kind === 'gateway') {
    if (GATEWAY_DEEP_RESEARCH_PATTERN.test(usage.model)) {
      return null
    }

    return {
      source: 'gateway',
      gatewayId: providerMeta.id as GatewayId,
      modelId: usage.model,
    }
  }

  const { model } = getModel(usage.model)

  if (!model || isDeepResearchModel(model)) {
    return null
  }

  if (!isModelLegacy(model)) {
    return { source: 'provider', modelId: model.id }
  }

  const replacementId = getReplacementModelId(model)

  return replacementId
    ? { source: 'provider', modelId: replacementId }
    : null
}

/**
 * The model that wrote the last reply of a chat as the API returns it, read
 * from the usage saved with that reply. Only the newest message counts: when
 * it is an unanswered question or a stopped reply without usage, its model is
 * not known, and an older reply may come from a model the user has left. The
 * page sends an unanswered question again by itself, so a guess would charge
 * the wrong model.
 *
 * A retired model gives its successor. There is no selection for a retired
 * model without one, for a model that left the catalog, and for a deep
 * research model: a follow-up question must not start a paid research because
 * the chat holds a report.
 *
 * What the voice of a call answered itself is skipped with its question: such
 * a reply carries the call and no chat model wrote it.
 */
export function getLastReplyModelSelection(
  messages: ReadonlyArray<SavedMessage>,
): ModelSelection | null {
  let lastIndex = messages.length - 1

  while (
    messages[lastIndex]?.role === 'assistant'
    && messages[lastIndex]?.voiceCallId
  ) {
    lastIndex -= 2
  }

  const lastMessage = messages[lastIndex]

  if (lastMessage?.role !== 'assistant') {
    return null
  }

  return toModelSelection(lastMessage.usage)
}
