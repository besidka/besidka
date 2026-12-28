import type { LanguageModelUsage } from 'ai'
import type { GatewayId, GatewayModel } from '#shared/types/gateways.d'
import type { ArtifactBridgeModel } from '#shared/utils/artifacts'
import {
  estimateGatewayMessageCost,
  parsePerTokenPrice,
  resolveGatewayLimitTier,
} from '#shared/utils/gateway-pricing'
import { gatewayIds } from '#shared/utils/gateways'
import { providerMeta } from '#shared/utils/provider-meta'
import {
  getCachedCloudflareGatewayCatalog,
  getCachedGatewayCatalog,
} from '~~/server/utils/gateways/catalog'
import { getCloudflareGatewayCredentials } from '~~/server/utils/gateways/cloudflare'
import { withoutKeyLimit } from '~~/server/utils/keys/resolver'
import {
  keyProviderIdForGateway,
  readOpenRouterCost,
  readVercelGatewayCost,
} from '~~/server/utils/gateways/index'
import type { LegalConsentRecord } from '~~/server/utils/legal/consent'
import { hasModelTransferConsent } from '~~/server/utils/legal/consent'
import { isTextGatewayModel } from '~~/server/utils/memory/catalog-usability'
import { isModelAllowed } from '~~/server/utils/organizations/policy'
import type { OrganizationPolicy } from '~~/server/utils/organizations/policy'
import type { KeyScope } from '~~/server/utils/keys/resolver'

const TOKENS_PER_MILLION = 1_000_000

interface BridgeLogger {
  set: (fields: Record<string, unknown>) => void
}

interface GatewayBridgeScope {
  keyScope: KeyScope
  availableKeys: ReadonlySet<string>
  legalConsent: LegalConsentRecord
}

export interface ArtifactBridgeGatewayModels {
  models: ArtifactBridgeModel[]
  unavailableGateways: string[]
}

export function getBridgeGatewayName(gatewayId: GatewayId): string {
  return providerMeta[gatewayId]?.label ?? gatewayId
}

async function loadCatalog(
  gatewayId: GatewayId,
  keyScope: KeyScope,
  logger: BridgeLogger,
): Promise<GatewayModel[]> {
  if (gatewayId !== 'cloudflare') {
    return await getCachedGatewayCatalog(gatewayId, { logger })
  }

  const credentials = await getCloudflareGatewayCredentials(
    withoutKeyLimit(keyScope),
  )

  return credentials
    ? await getCachedCloudflareGatewayCatalog(credentials, { logger })
    : []
}

function pricePerMillion(value: string | undefined): number | null {
  const price = parsePerTokenPrice(value)

  return price === null ? null : price * TOKENS_PER_MILLION
}

/**
 * The text models of every gateway the viewer has a key for, in the order of
 * the gateway catalogs. A model whose maker needs a transfer consent that the
 * viewer has not given is left out, as in the direct list. A gateway whose
 * catalog cannot be read is named in `unavailableGateways`, so the modal can
 * say so instead of claiming that there is no key. `policy` leaves out what
 * the organization does not allow.
 */
export async function listArtifactBridgeGatewayModels(
  scope: GatewayBridgeScope,
  policy: OrganizationPolicy | null,
  logger: BridgeLogger,
): Promise<ArtifactBridgeGatewayModels> {
  const models: ArtifactBridgeModel[] = []
  const unavailableGateways: string[] = []

  for (const gatewayId of gatewayIds) {
    if (!scope.availableKeys.has(keyProviderIdForGateway(gatewayId))) {
      continue
    }

    const gatewayName = getBridgeGatewayName(gatewayId)
    let catalog: GatewayModel[]

    try {
      catalog = await loadCatalog(gatewayId, scope.keyScope, logger)
    } catch {
      unavailableGateways.push(gatewayName)

      continue
    }

    for (const model of catalog) {
      const isAllowed = isTextGatewayModel(model)
        && hasModelTransferConsent(scope.legalConsent, {
          gatewayId,
          modelId: model.id,
        })
        && isModelAllowed(policy, {
          gatewayId,
          modelId: model.id,
          priceTier: resolveGatewayLimitTier(model, catalog),
          supportsImageGeneration: model.supportsImageGeneration,
        })

      if (!isAllowed) {
        continue
      }

      models.push({
        id: model.id,
        name: model.name,
        providerId: gatewayId,
        providerName: gatewayName,
        gatewayId,
        inputPricePerMillion: pricePerMillion(model.pricing?.input),
        outputPricePerMillion: pricePerMillion(model.pricing?.output),
      })
    }
  }

  return { models, unavailableGateways }
}

/**
 * The catalog entry of one gateway model the viewer may call, or `null` when
 * there is no key for the gateway or the model is not a text model of its
 * catalog.
 */
export async function findArtifactBridgeGatewayModel(
  scope: Omit<GatewayBridgeScope, 'legalConsent'>,
  gatewayId: GatewayId,
  modelId: string,
  logger: BridgeLogger,
): Promise<GatewayModel | null> {
  if (!scope.availableKeys.has(keyProviderIdForGateway(gatewayId))) {
    return null
  }

  const catalog = await loadCatalog(gatewayId, scope.keyScope, logger)

  return catalog.find((model) => {
    return model.id === modelId && isTextGatewayModel(model)
  }) ?? null
}

/**
 * What one gateway call cost: the amount the gateway billed, else the tokens
 * at the catalog price, else `null`. Never 0 for an unknown cost.
 */
export function getArtifactBridgeGatewayCost(input: {
  model: GatewayModel
  usage: LanguageModelUsage
  providerMetadata: unknown
}): number | null {
  const billed = readOpenRouterCost(input.providerMetadata)
    ?? readVercelGatewayCost(input.providerMetadata)

  if (billed !== undefined) {
    return billed
  }

  const { inputTokens, outputTokens } = input.usage

  if (inputTokens === undefined && outputTokens === undefined) {
    return null
  }

  return estimateGatewayMessageCost(input.model, {
    inputTokens: inputTokens ?? 0,
    outputTokens: outputTokens ?? 0,
  }) ?? null
}
