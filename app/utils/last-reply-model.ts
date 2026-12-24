import type { ModelSelection } from '#shared/types/model-selection.d'
import type { GatewayId } from '#shared/types/gateways.d'
import type { MessageUsage } from '#shared/types/message-usage.d'
import { getModel } from '#shared/utils/model'
import { resolveProviderMetaByKeyProviderId } from '#shared/utils/provider-meta'
import { isDeepResearchModel } from '#shared/utils/research'

interface SavedMessage {
  role: string
  usage?: MessageUsage | null
}

function toModelSelection(
  usage: MessageUsage | null | undefined,
): ModelSelection | null {
  if (!usage?.model) {
    return null
  }

  const providerMeta = resolveProviderMetaByKeyProviderId(usage.provider)

  if (providerMeta?.kind === 'gateway') {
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

  return { source: 'provider', modelId: model.id }
}

/**
 * The model that wrote the last reply of a chat as the API returns it, read
 * from the usage saved with that reply. A stopped reply has no usage, so the
 * reply before it counts. A deep research model is skipped: a follow-up
 * question must not start a paid research because the chat holds a report. So
 * is a model that left the catalog.
 */
export function getLastReplyModelSelection(
  messages: ReadonlyArray<SavedMessage>,
): ModelSelection | null {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index]!

    if (message.role !== 'assistant') {
      continue
    }

    const selection = toModelSelection(message.usage)

    if (selection) {
      return selection
    }
  }

  return null
}
