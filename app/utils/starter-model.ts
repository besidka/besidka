import { getModel } from '#shared/utils/model'
import { isModelLegacy } from '#shared/utils/model-lifecycle'
import { providerMeta } from '#shared/utils/provider-meta'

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
  { providerId: 'moonshotai', modelId: 'kimi-k3.1-pro' },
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
 * for themselves while the organization pays for another.
 */
export function pickStarterModelId(
  defaultModelId: string,
  savedKeyProviderIds: readonly string[],
  organizationKeyProviderIds: readonly string[] = [],
): string | null {
  const isStarterPaid = STARTER_MODELS.some((starter) => {
    return organizationKeyProviderIds.includes(
      keyProviderIdOf(starter.providerId) ?? '',
    )
  })
  const saved = new Set(isStarterPaid
    ? organizationKeyProviderIds
    : savedKeyProviderIds)
  const defaultKeyProviderId = keyProviderIdOf(
    getModel(defaultModelId).provider?.id,
  )

  if (defaultKeyProviderId && saved.has(defaultKeyProviderId)) {
    return null
  }

  for (const starter of STARTER_MODELS) {
    const keyProviderId = keyProviderIdOf(starter.providerId)

    if (!keyProviderId || !saved.has(keyProviderId)) {
      continue
    }

    const starterModelId = getStarterModelId(starter.providerId)

    if (starterModelId) {
      return starterModelId
    }
  }

  return null
}
