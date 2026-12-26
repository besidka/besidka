import type { GatewayId } from '#shared/types/gateways.d'
import { parsePerTokenPrice } from '#shared/utils/gateway-pricing'
import {
  parseUsdPrice,
  toPricePerMillion,
} from '#shared/utils/prompt-cache-estimate'
import { providerMeta } from '#shared/utils/provider-meta'
import type { KnowledgeReadingModel } from '~/types/knowledge-ui.d'

const TOKENS_PER_MILLION = 1_000_000

function toGatewayPrice(value: string | undefined): number | null {
  const price = parsePerTokenPrice(value)

  return price === null ? null : price * TOKENS_PER_MILLION
}

/**
 * The model of the chat picker, as "Read with a model" needs it: its route,
 * the company the pages go to, whether it sees images and its prices per
 * million tokens. A gateway model whose catalog says nothing about images
 * counts as able to see them, the same rule as for chat attachments; the
 * server refuses it when it cannot.
 */
export function useKnowledgeReadingModel() {
  const { selection, gatewayModel, name } = useSelectedModelInfo()

  return computed<KnowledgeReadingModel>(() => {
    const current = selection.value

    if (current.source === 'gateway') {
      const gatewayId: GatewayId = current.gatewayId

      return {
        modelId: current.modelId,
        gatewayId,
        name: name.value,
        recipientName: providerMeta[gatewayId]?.label ?? gatewayId,
        seesImages: gatewayModel.value?.modalities?.input
          ?.includes('image') ?? true,
        inputPrice: toGatewayPrice(gatewayModel.value?.pricing?.input),
        outputPrice: toGatewayPrice(gatewayModel.value?.pricing?.output),
      }
    }

    const { model, provider } = getModel(current.modelId)
    const inputAmount = parseUsdPrice(model?.price.input)
    const outputAmount = parseUsdPrice(model?.price.output)
    const unitTokens = model?.price.tokens ?? TOKENS_PER_MILLION

    return {
      modelId: current.modelId,
      gatewayId: null,
      name: name.value,
      recipientName: provider?.name ?? 'its provider',
      seesImages: model?.modalities.input.includes('image') ?? false,
      inputPrice: inputAmount === null
        ? null
        : toPricePerMillion(inputAmount, unitTokens),
      outputPrice: outputAmount === null
        ? null
        : toPricePerMillion(outputAmount, unitTokens),
    }
  })
}
