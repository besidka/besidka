import { getModelCostMap } from '~~/server/utils/ai/cost-map'
import { getModel } from '#shared/utils/model'
import { resolveReasoningLevelForModel } from '~~/server/utils/providers/reasoning'
import {
  isModelAllowed,
  loadScopeOffTools,
} from '~~/server/utils/organizations/policy'
import type { OrganizationPolicy } from '~~/server/utils/organizations/policy'
import type { SharedV2ProviderOptions } from '@ai-sdk/provider'
import type { LanguageModel } from 'ai'
import type { SentReasoningEffort } from '#shared/types/gateways.d'
import type { Model, SupportedProviderId } from '#shared/types/providers.d'
import { areModelsLimited } from '#shared/utils/allowed-models'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import { createError } from 'evlog'
import { providers } from '~~/providers'
import type { LegalConsentRecord } from '~~/server/utils/legal/consent'
import { withoutUnconsentedTransferProviders } from '~~/server/utils/legal/consent'
import { isUsableMemoryCatalogModel } from '~~/server/utils/memory/catalog-usability'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import { listKeyProviders } from '~~/server/utils/keys/resolver'

type DbClient = ReturnType<typeof useDb>

export const DIRECT_MODEL_PROVIDER_ORDER = [
  'openai',
  'anthropic',
  'qwen',
  'deepseek',
  'google',
  'moonshotai',
  'xai',
] as const

/** A direct model has three levels, and a gateway can also get another one. */
export type DirectModelReasoning = SentReasoningEffort | undefined

export type DirectModelProviderOptions = SharedV2ProviderOptions

export interface DirectModelInstance {
  model: LanguageModel
  reasoning: DirectModelReasoning
  providerOptions: DirectModelProviderOptions
}

export interface DirectModelCandidate {
  providerId: SupportedProviderId
  modelId: string
  modelName: string
}

export function isDirectModelProvider(
  providerId: string,
): providerId is SupportedProviderId {
  return (DIRECT_MODEL_PROVIDER_ORDER as readonly string[])
    .includes(providerId)
}

/**
 * The key-provider ids that the space has a key for, minus the providers whose
 * cross-border transfer the user has not consented to. Gateway keys stay in
 * the set under their own key-provider id; callers that need a direct
 * provider check `isDirectModelProvider` themselves.
 */
export async function readAvailableKeys(
  scope: KeyScope,
  db: DbClient,
  legalConsent: LegalConsentRecord,
): Promise<Set<string>> {
  const providerIds = await listKeyProviders({
    db,
    scope,
  })

  return withoutUnconsentedTransferProviders(providerIds, legalConsent)
}

function toDirectModelCandidate(
  providerId: SupportedProviderId,
  model: Model,
): DirectModelCandidate {
  return { providerId, modelId: model.id, modelName: model.name }
}

function findCheapestAllowedModel(
  availableKeys: ReadonlySet<string>,
  policy: OrganizationPolicy,
): DirectModelCandidate | null {
  const costMap = getModelCostMap()
  const candidates = DIRECT_MODEL_PROVIDER_ORDER
    .filter(providerId => availableKeys.has(providerId))
    .flatMap((providerId) => {
      const provider = providers.find(({ id }) => id === providerId)

      return (provider?.models ?? [])
        .filter((model) => {
          return isUsableMemoryCatalogModel(model)
            && isModelAllowed(policy, { modelId: model.id })
        })
        .map((model) => {
          return {
            candidate: toDirectModelCandidate(providerId, model),
            price: costMap[model.id]?.output ?? Infinity,
          }
        })
    })
    .toSorted((first, second) => first.price - second.price)

  return candidates[0]?.candidate ?? null
}

function findSiteDefault(
  availableKeys: ReadonlySet<string>,
  policy: OrganizationPolicy | null,
  defaultModelId: string | null | undefined,
): DirectModelCandidate | null {
  for (const providerId of DIRECT_MODEL_PROVIDER_ORDER) {
    const provider = providers.find(({ id }) => id === providerId)
    const model = provider?.models.find(({ id }) => id === defaultModelId)

    if (!model) {
      continue
    }

    return availableKeys.has(providerId)
      && isUsableMemoryCatalogModel(model)
      && isModelAllowed(policy, { modelId: model.id })
      ? toDirectModelCandidate(providerId, model)
      : null
  }

  return null
}

/**
 * The cheap default for background-style work on the user's own key: the
 * model that the site admin set (BES-797) when its provider has a usable key
 * and the organization allows it, else the first provider in
 * `DIRECT_MODEL_PROVIDER_ORDER` with a usable key and a catalog model flagged
 * `forProjectMemory`. When the organization allows none of those, it is the
 * cheapest model that it does allow. `null` when no direct key fits.
 */
export function resolveCheapestDirectModel(
  availableKeys: ReadonlySet<string>,
  policy: OrganizationPolicy | null,
  defaultModelId?: string | null,
): DirectModelCandidate | null {
  const siteDefault = findSiteDefault(availableKeys, policy, defaultModelId)

  if (siteDefault) {
    return siteDefault
  }

  for (const providerId of DIRECT_MODEL_PROVIDER_ORDER) {
    if (!availableKeys.has(providerId)) {
      continue
    }

    const provider = providers.find((candidate) => {
      return candidate.id === providerId
    })
    const cheapModel = provider?.models.find((model) => {
      return model.forProjectMemory
        && isUsableMemoryCatalogModel(model)
        && isModelAllowed(policy, { modelId: model.id })
    })

    if (cheapModel) {
      return toDirectModelCandidate(providerId, cheapModel)
    }
  }

  return policy && areModelsLimited(policy)
    ? findCheapestAllowedModel(availableKeys, policy)
    : null
}

function toProviderOptions(
  providerId: SupportedProviderId,
  providerOptions: SharedV2ProviderOptions,
): DirectModelProviderOptions {
  return { [providerId]: providerOptions }
}

/**
 * Builds a text model on the user's own direct provider key, without files
 * and without a gateway. Reasoning is minimal (OpenAI `low`, every other
 * provider `off`) unless the caller asks for a level. Transfer consent must
 * be checked by the caller first.
 */
export async function instantiateDirectModel(
  providerId: string | null,
  modelId: string,
  scope: KeyScope,
  requestedReasoning?: ReasoningLevel,
): Promise<DirectModelInstance> {
  const offTools = await loadScopeOffTools(scope)
  const lowestLevel = providerId === 'openai' ? 'low' : 'off'
  /** `off` can mean High: the default of a model that always reasons. */
  const reasoningLevel = offTools.has('high-reasoning')
    ? resolveReasoningLevelForModel(
      getModel(modelId).model,
      requestedReasoning ?? lowestLevel,
      offTools,
    )
    : requestedReasoning ?? lowestLevel

  if (providerId === 'google') {
    const { instance, reasoning, providerOptions } = await useGoogle(
      scope,
      modelId,
      [],
      reasoningLevel,
    )

    return {
      model: instance,
      reasoning,
      providerOptions: toProviderOptions(providerId, providerOptions),
    }
  }

  if (providerId === 'openai') {
    const { instance, reasoning, providerOptions } = await useOpenAI(
      scope,
      modelId,
      [],
      reasoningLevel,
    )

    return {
      model: instance,
      reasoning,
      providerOptions: toProviderOptions(providerId, providerOptions),
    }
  }

  if (providerId === 'anthropic') {
    const { instance, reasoning, providerOptions } = await useAnthropic(
      scope,
      modelId,
      [],
      reasoningLevel,
    )

    return {
      model: instance,
      reasoning,
      providerOptions: toProviderOptions(providerId, providerOptions),
    }
  }

  if (providerId === 'xai') {
    const { instance, reasoning, providerOptions } = await useXai(
      scope,
      modelId,
      [],
      reasoningLevel,
    )

    return {
      model: instance,
      reasoning,
      providerOptions: toProviderOptions(providerId, providerOptions),
    }
  }

  if (providerId === 'deepseek') {
    const { instance, reasoning, providerOptions } = await useDeepSeek(
      scope,
      modelId,
      [],
      reasoningLevel,
    )

    return {
      model: instance,
      reasoning,
      providerOptions: toProviderOptions(providerId, providerOptions),
    }
  }

  if (providerId === 'moonshotai') {
    const { instance, reasoning, providerOptions } = await useMoonshotAi(
      scope,
      modelId,
      [],
      reasoningLevel,
    )

    return {
      model: instance,
      reasoning,
      providerOptions: toProviderOptions(providerId, providerOptions),
    }
  }

  if (providerId === 'qwen') {
    const { instance, reasoning, providerOptions } = await useQwen(
      scope,
      modelId,
      [],
      reasoningLevel,
    )

    return {
      model: instance,
      reasoning,
      providerOptions: toProviderOptions(providerId, providerOptions),
    }
  }

  throw createError({
    message: 'Unsupported memory provider',
    status: 400,
    why: `Provider ${providerId} is not supported for memory.`,
  })
}
