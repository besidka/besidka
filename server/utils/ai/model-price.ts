import type { GatewayId } from '#shared/types/gateways.d'
import { getModel } from '#shared/utils/model'
import { parsePerTokenPrice } from '#shared/utils/gateway-pricing'
import { parseUpperBoundPrice } from '~~/providers/merge'
import {
  findGatewayCatalogModel,
  getCachedCloudflareGatewayCatalog,
  getCachedGatewayCatalog,
} from '~~/server/utils/gateways/catalog'
import { getCloudflareGatewayCredentials } from '~~/server/utils/gateways/cloudflare'
import { withoutKeyLimit } from '~~/server/utils/keys/resolver'
import type { KeyScope } from '~~/server/utils/keys/resolver'

const TOKENS_PER_MILLION = 1_000_000

export interface ModelPricePerMillion {
  input: number
  output: number
}

export interface PricedModelSelection {
  gatewayId: GatewayId | null
  modelId: string
}

function resolveDirectPrice(modelId: string): ModelPricePerMillion | null {
  const { model } = getModel(modelId)

  if (!model?.price || model.price.tokens !== TOKENS_PER_MILLION) {
    return null
  }

  const input = parseUpperBoundPrice(model.price.input ?? '')
  const output = parseUpperBoundPrice(model.price.output ?? '')

  if (input === null || output === null) {
    return null
  }

  return { input, output }
}

async function resolveGatewayPrice(
  scope: KeyScope,
  gatewayId: GatewayId,
  modelId: string,
): Promise<ModelPricePerMillion | null> {
  const catalogModel = await findGatewayCatalogModel(async () => {
    if (gatewayId !== 'cloudflare') {
      return await getCachedGatewayCatalog(gatewayId)
    }

    const credentials = await getCloudflareGatewayCredentials(
      withoutKeyLimit(scope),
    )

    if (!credentials) {
      return []
    }

    return await getCachedCloudflareGatewayCatalog(credentials)
  }, modelId)
  const input = parsePerTokenPrice(catalogModel?.pricing?.input)
  const output = parsePerTokenPrice(catalogModel?.pricing?.output)

  if (input === null || output === null) {
    return null
  }

  return {
    input: input * TOKENS_PER_MILLION,
    output: output * TOKENS_PER_MILLION,
  }
}

/**
 * The highest price that can apply to a model, in dollars for one million
 * tokens, for estimates of background work. `null` means that the price is
 * unknown, never that the model is free.
 */
export async function resolveModelPricePerMillion(
  scope: KeyScope,
  selection: PricedModelSelection,
): Promise<ModelPricePerMillion | null> {
  if (selection.gatewayId) {
    return await resolveGatewayPrice(
      scope,
      selection.gatewayId,
      selection.modelId,
    )
  }

  return resolveDirectPrice(selection.modelId)
}
