import type { GatewayId, GatewayModel } from '#shared/types/gateways.d'
import type {
  AllowedModelInput,
  PricedModelInput,
} from '#shared/utils/allowed-models'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import type { OrganizationPolicy } from '~~/server/utils/organizations/policy'
import { createError } from 'evlog'
import { resolveGatewayLimitTier } from '#shared/utils/gateway-pricing'
import { providerMeta } from '#shared/utils/provider-meta'
import {
  getCachedCloudflareGatewayCatalog,
  getCachedGatewayCatalog,
} from '~~/server/utils/gateways/catalog'
import { getCloudflareGatewayCredentials } from '~~/server/utils/gateways/cloudflare'
import { withoutKeyLimit } from '~~/server/utils/keys/resolver'

interface PriceLogger {
  set: (fields: Record<string, unknown>) => void
}

async function loadCatalog(
  gatewayId: GatewayId,
  scope: KeyScope,
  logger?: PriceLogger,
): Promise<GatewayModel[]> {
  if (gatewayId !== 'cloudflare') {
    return await getCachedGatewayCatalog(gatewayId, { logger })
  }

  const credentials = await getCloudflareGatewayCredentials(
    withoutKeyLimit(scope),
  )

  return credentials
    ? await getCachedCloudflareGatewayCatalog(credentials, { logger })
    : []
}

/**
 * The model with its price for `assertModelAllowed` and `isModelAllowed`
 * (BES-848), and whether it makes images. For a gateway's model both are only
 * in the list of the gateway, so it is read only when the organization has a
 * highest price or turned image generation off. A model without a known price
 * does not fit under one. A list that cannot be read is an error of its own:
 * the model may well be allowed.
 */
export async function withGatewayPrice(
  policy: OrganizationPolicy | null,
  model: AllowedModelInput,
  scope: KeyScope,
  logger?: PriceLogger,
): Promise<PricedModelInput> {
  const { gatewayId, modelId } = model

  if (
    !gatewayId
    || !policy
    || !(policy.highestPrice || policy.offTools.has('image-generation'))
  ) {
    return model
  }

  let catalog: GatewayModel[]

  try {
    catalog = await loadCatalog(gatewayId, scope, logger)
  } catch {
    const gatewayName = providerMeta[gatewayId]?.label ?? gatewayId

    throw createError({
      message: `Could not check ${modelId}`,
      status: 502,
      why: `${policy.organizationName} limits which models members can use, `
        + `and the model list of ${gatewayName} did not load.`,
      fix: 'Try again in a moment, or choose a model of a direct provider.',
    })
  }

  const listed = catalog.find(({ id }) => id === modelId)

  return {
    ...model,
    priceTier: listed ? resolveGatewayLimitTier(listed, catalog) : null,
    supportsImageGeneration: listed ? listed.supportsImageGeneration : null,
  }
}
