import type { Tools } from '#shared/types/chats.d'
import type { GatewayId } from '#shared/types/gateways.d'
import type { OffOfferTools } from '#shared/utils/site-offer-tools'
import type {
  KeyPayer,
  KeyScope,
  UsableKeyProviderId,
} from '~~/server/utils/keys/resolver'
import {
  getControllerModelId,
  getModel,
} from '#shared/utils/model'
import { providerMeta } from '#shared/utils/provider-meta'
import { findKeyPayer } from '~~/server/utils/keys/resolver'
import { dropRefusedTools } from '~~/server/utils/chats/refused-tools'
import {
  assertToolsOnSiteKey,
  isProviderTool,
  withoutOffOfferTools,
} from '~~/server/utils/site/free-access-tools'

type DbClient = ReturnType<typeof useDb>

/**
 * Who pays for the chat model of a request, with what the offer turned off
 * when it is the site. Null without a read while the site cannot pay. It
 * throws when D1 does not answer, so no switch is ever skipped.
 */
export async function findModelPayer(input: {
  db: DbClient
  scope: KeyScope
  gatewayId: GatewayId | undefined
  modelId: string
}): Promise<KeyPayer | null> {
  const { db, gatewayId, modelId, scope } = input

  if (!scope.siteService) {
    return null
  }

  const { model, provider } = getModel(modelId)
  const providerId = gatewayId ?? provider?.id
  const keyProviderId = providerId && providerMeta[providerId]?.keyProviderId

  return keyProviderId
    ? await findKeyPayer({
      db,
      scope,
      provider: keyProviderId as UsableKeyProviderId,
      modelId: gatewayId || !model ? modelId : getControllerModelId(model),
    })
    : null
}

/**
 * Refuses a send that asks a key of the site for a tool it does not pay for,
 * and takes the tool off a saved first message (`dropRefusedTools`).
 */
export async function refuseToolsOnSiteKey(input: {
  db: DbClient
  scope: KeyScope
  offOfferTools: OffOfferTools
  /** What the send would use. */
  tools: Readonly<Tools>
  /** What the request asks for, also when the saved tools win over it. */
  requestedTools: Readonly<Tools>
  firstUserMessage?: { id: string, tools?: Tools | null }
}): Promise<void> {
  const {
    db, firstUserMessage, offOfferTools, requestedTools, scope, tools,
  } = input

  try {
    assertToolsOnSiteKey(scope, [...tools, ...requestedTools], offOfferTools)
  } catch (exception) {
    await dropRefusedTools(db, firstUserMessage, (savedTools) => {
      return withoutOffOfferTools(savedTools, offOfferTools)
    })

    throw exception
  }
}

/**
 * The tools of the first answer in a chat. The saved message decides, so a
 * retry runs as the first try did. But a refusal takes a tool off the saved
 * message, and a person who then adds an own key and still asks for that tool
 * must get it, not an answer without it (BES-801).
 */
export function resolveFirstMessageTools(
  scope: Pick<KeyScope, 'siteService'>,
  savedTools: Tools,
  requestedTools: Tools,
): Tools {
  const isRefusedToolAsked = scope.siteService !== undefined
    && requestedTools.some((tool) => {
      return isProviderTool(tool) && !savedTools.includes(tool)
    })

  return isRefusedToolAsked ? requestedTools : savedTools
}
