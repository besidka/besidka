import type { ModelSelection } from '#shared/types/model-selection.d'
import type { ModelLimits } from '#shared/utils/allowed-models'
import {
  areModelsLimited,
  isAllowedModel,
  readAllowedModelKey,
} from '#shared/utils/allowed-models'
import { getModel, isImageGenerationModel } from '#shared/utils/model'
import { isModelLegacy } from '#shared/utils/model-lifecycle'
import { MODEL_PRICE_TIERS } from '#shared/utils/organization-models'
import { providerMeta } from '#shared/utils/provider-meta'
import { getProviders } from '#shared/utils/providers'

/**
 * One cheap, widely available model per direct provider, in the order a new
 * user with keys for several providers should be offered them. Gateways are
 * left out on purpose: a send never defaults to a gateway.
 */
export const STARTER_MODELS: ReadonlyArray<{
  providerId: string
  modelId: string
}> = [
  { providerId: 'google', modelId: 'gemini-3.5-flash-lite' },
  { providerId: 'deepseek', modelId: 'deepseek-flash' },
  { providerId: 'anthropic', modelId: 'claude-haiku-5-5' },
  { providerId: 'openai', modelId: 'gpt-5.6-luna' },
  { providerId: 'qwen', modelId: 'qwen3.7-flash' },
  { providerId: 'moonshotai', modelId: 'kimi-k3.2-flash' },
  { providerId: 'xai', modelId: 'grok-4.20-0309-non-reasoning' },
]

/**
 * The starter model of one provider, or null when the provider has none or
 * its starter model is no longer supported.
 */
export function getStarterModelId(
  providerId: string | undefined,
): string | null {
  const starter = STARTER_MODELS.find((candidate) => {
    return candidate.providerId === providerId
  })

  if (!starter) {
    return null
  }

  const { model } = getModel(starter.modelId)

  if (!model || isModelLegacy(model)) {
    return null
  }

  return starter.modelId
}

function keyProviderIdOf(providerId: string | undefined): string | undefined {
  if (!providerId) {
    return undefined
  }

  return providerMeta[providerId]?.keyProviderId
}

/**
 * The model to preselect for a user who never picked one, or null to keep
 * the default. The default stays when its provider has a saved key, or when
 * no starter provider has one (the picker's own key warnings take over). In an
 * organization its keys come first, so nobody starts on a model that they pay
 * for themselves while the organization pays for another. When it allows only
 * some models, the default and the starters it left out do not count, and
 * without any of them it is the first allowed model that has a key, or the
 * cheapest one when the organization has no list of its own.
 *
 * `builtInModelId` is the default in the code, when `defaultModelId` is the
 * one of the site admin: it goes before the starters, so another default of the
 * site takes nothing from a person who has no key for it.
 *
 * A model that the site pays for comes before everything (BES-801), while the
 * person has no key of its provider here: the default if it is one of
 * `freeModelKeys`, else the first of them.
 *
 * The answer is a key of `shared/utils/allowed-models.ts`: a direct model is
 * its id. It is a model of a gateway only when the admins allowed no direct
 * one that has a key.
 */
export function pickStarterModelId(
  defaultModelId: string,
  savedKeyProviderIds: readonly string[],
  organizationKeyProviderIds: readonly string[] = [],
  limits: ModelLimits | null = null,
  builtInModelId: string = defaultModelId,
  freeModelKeys: readonly string[] = [],
): string | null {
  const freeModelIds = listFreeStarterIds(
    freeModelKeys,
    savedKeyProviderIds,
    limits,
  )

  if (freeModelIds.length) {
    return freeModelIds.includes(defaultModelId) ? null : freeModelIds[0]!
  }

  const starters = STARTER_MODELS.filter(({ providerId, modelId }) => {
    return getStarterModelId(providerId) !== null
      && isAllowedModel(limits, { modelId })
  })
  const isStarterPaid = starters.some((starter) => {
    return organizationKeyProviderIds.includes(
      keyProviderIdOf(starter.providerId) ?? '',
    )
  })
  const saved = new Set(isStarterPaid
    ? organizationKeyProviderIds
    : savedKeyProviderIds)
  const hasKey = (providerId: string | undefined) => {
    return saved.has(keyProviderIdOf(providerId) ?? '')
  }

  const isReady = (modelId: string) => {
    return isAllowedModel(limits, { modelId })
      && hasKey(getModel(modelId).provider?.id)
  }

  if (isReady(defaultModelId)) {
    return null
  }

  if (isReady(builtInModelId)) {
    return builtInModelId
  }

  return starters.find(({ providerId }) => hasKey(providerId))?.modelId
    ?? findAllowedModelKey(limits, hasKey)
}

/**
 * Without the models of gateways, which are never a default. An own key and a
 * key of the organization both win over the key of the site.
 */
function listFreeStarterIds(
  freeModelKeys: readonly string[],
  savedKeyProviderIds: readonly string[],
  limits: ModelLimits | null,
): string[] {
  return freeModelKeys.filter((key) => {
    const { gatewayId, modelId } = readAllowedModelKey(key)
    const keyProviderId = keyProviderIdOf(getModel(modelId).provider?.id)

    return !gatewayId
      && keyProviderId !== undefined
      && !savedKeyProviderIds.includes(keyProviderId)
      && isAllowedModel(limits, { modelId })
  })
}

/** The chat models of the catalog, the cheapest ones first. */
function listCatalogModelIds(): string[] {
  return getProviders().providers
    .flatMap(({ models }) => models)
    .filter((model) => {
      return !isModelLegacy(model)
        && !model.research
        && !isImageGenerationModel(model)
    })
    .toSorted((first, second) => {
      return MODEL_PRICE_TIERS.indexOf(first.priceTier)
        - MODEL_PRICE_TIERS.indexOf(second.priceTier)
    })
    .map(({ id }) => id)
}

/** The direct models come first, because a gateway is never a default. */
function findAllowedModelKey(
  limits: ModelLimits | null,
  hasKey: (providerId: string | undefined) => boolean,
): string | null {
  if (!limits || !areModelsLimited(limits)) {
    return null
  }

  const models = [...limits.allowedModels ?? listCatalogModelIds()]
    .map(key => ({ key, ...readAllowedModelKey(key) }))
    .filter(model => isAllowedModel(limits, model))
  const direct = models.find(({ gatewayId, modelId }) => {
    return !gatewayId && hasKey(getModel(modelId).provider?.id)
  })
  const fromGateway = models.find(({ gatewayId }) => {
    return gatewayId && hasKey(gatewayId)
  })

  return (direct ?? fromGateway)?.key ?? null
}

/**
 * How the `model` preference keeps a model that Besidka picked. It reads as
 * any other selection, and the mark tells it from a choice of the person, so
 * the next page load can pick again for the space that is open.
 */
export function serializeStarterSelection(selection: ModelSelection): string {
  return JSON.stringify({ ...selection, isStarter: true })
}

export function isStarterSelection(raw: string): boolean {
  if (!raw.startsWith('{')) {
    return false
  }

  try {
    return JSON.parse(raw)?.isStarter === true
  } catch {
    return false
  }
}
