import { withGatewayPrice } from '~~/server/utils/organizations/model-price'
import {
  assertModelAllowed,
  getOffTools,
  loadKeyScopePolicy,
} from '~~/server/utils/organizations/policy'
import type { ResearchKeyOwners } from '#shared/types/research.d'
import type { GatewayModel } from '#shared/types/gateways.d'
import type { ReasoningLevel } from '#shared/types/reasoning.d'
import type {
  CustomResearchStartOptions,
  ResearchBudget,
  ResearchSearchProvider,
} from '#shared/types/research-custom.d'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type {
  CustomResearchSelection,
} from '~~/server/utils/research/custom/types.d'
import { createError } from 'evlog'
import { DEFAULT_EXA_SEARCH_LEVEL } from '#shared/utils/exa-search-level'
import { getModel } from '#shared/utils/model'
import { providerMeta } from '#shared/utils/provider-meta'
import {
  getResearchCaps,
  hasNativeResearchSearch,
  isCustomResearchGatewayModel,
  isCustomResearchModel,
  isHostedResearchSearch,
  isResearchSearchProvider,
  RESEARCH_KEY_SEARCH_PROVIDERS,
  resolveResearchReasoning,
  resolveResearchSearchProvider,
} from '#shared/utils/research-custom'
import {
  resolveExaPageReadUsd,
  resolveExternalSearchRates,
} from '~~/server/utils/ai/external-search-cost'
import { resolveModelPricePerMillion } from '~~/server/utils/ai/model-price'
import { RESEARCH_PARALLEL_SEGMENTS } from '~~/server/utils/research/custom/advance'
import {
  resolveNativeSearchPrice,
} from '~~/server/utils/research/custom/native-price'
import { isDirectModelProvider } from '~~/server/utils/ai/resolve-cheapest-model'
import { useChatProvider } from '~~/server/utils/chats/provider'
import {
  findGatewayCatalogModel,
  getCachedCloudflareGatewayCatalog,
  getCachedGatewayCatalog,
} from '~~/server/utils/gateways/catalog'
import { getCloudflareGatewayCredentials } from '~~/server/utils/gateways/cloudflare'
import { keyProviderIdForGateway } from '~~/server/utils/gateways/index'
import type { KeyScope, UsableKeyProviderId } from '~~/server/utils/keys/resolver'
import {
  listAvailableKeys,
  withoutKeyLimit,
} from '~~/server/utils/keys/resolver'
import { createLimitReachedError } from '~~/server/utils/keys/usage-limit'
import { toResearchKeyOwners } from '~~/server/utils/research/key-owners'
import {
  assertModelTransferConsent,
  readLegalConsent,
} from '~~/server/utils/legal/consent'
import {
  estimateNativeFirstRoundUsd,
  estimateResearchCost,
  estimateResearchWritingReserveUsd,
  getMinimumResearchCostCapUsd,
  getResearchTokenFamily,
} from '~~/server/utils/research/custom/estimate'
import { createMissingKeyError } from '~~/server/utils/keys/owner-copy'

type DbClient = ReturnType<typeof useDb>

export interface CustomResearchSetupInput {
  db: DbClient
  scope: KeyScope
  modelId: string
  options: Pick<
    CustomResearchStartOptions,
    'gateway' | 'preset' | 'searchProvider' | 'reasoning'
  >
  brief: string
  chatContext?: string
  /** The research mock needs no key. */
  isMock: boolean
  logger?: LoggerLike
}

export interface CustomResearchSetup {
  selection: CustomResearchSelection
  /** The key provider of the model, as the statistics name it. */
  keyProviderId: string
  /** Whose keys the run starts on, and stays on. */
  keyOwners: ResearchKeyOwners
  searchProvider: ResearchSearchProvider
  availableSearchProviders: ResearchSearchProvider[]
  budget: ResearchBudget
  minCostCapUsd: number
}

function createUnsupportedModelError(modelName: string) {
  return createError({
    message: 'This model cannot run custom deep research.',
    status: 400,
    why: `${modelName} does not support tool calling.`,
    fix: 'Pick a model with the deep research icon.',
  })
}

async function loadGatewayModel(
  input: CustomResearchSetupInput,
): Promise<GatewayModel | undefined> {
  const { logger, modelId, options, scope } = input
  const { gateway } = options

  return await findGatewayCatalogModel(async () => {
    if (gateway !== 'cloudflare') {
      return await getCachedGatewayCatalog(gateway!, { logger })
    }

    const credentials = await getCloudflareGatewayCredentials(
      withoutKeyLimit(scope),
    )

    return credentials
      ? await getCachedCloudflareGatewayCatalog(credentials, { logger })
      : []
  }, modelId, logger)
}

interface ResolvedModel {
  selection: CustomResearchSelection
  /** `null` when the model gives no choice of a level. */
  reasoning: ReasoningLevel | null
}

async function resolveModel(
  input: CustomResearchSetupInput,
): Promise<ResolvedModel> {
  const { db, modelId, options, scope } = input

  const policy = await loadKeyScopePolicy(db, scope)

  assertModelAllowed(policy, await withGatewayPrice(
    policy,
    { gatewayId: options.gateway, modelId },
    scope,
    input.logger,
  ))

  if (options.gateway) {
    const catalogModel = await loadGatewayModel(input)

    if (!catalogModel) {
      throw createError({
        message: 'This model is not available right now.',
        status: 400,
        why: 'The catalog of the gateway does not list this model.',
        fix: 'Try again in a minute or pick another model.',
      })
    }

    if (!isCustomResearchGatewayModel(catalogModel)) {
      throw createUnsupportedModelError(catalogModel.name)
    }

    return {
      selection: { providerId: null, gatewayId: options.gateway, modelId },
      reasoning: resolveResearchReasoning(options.reasoning, {
        gatewayId: options.gateway,
        supportsReasoning: catalogModel.supportsReasoning,
      }, getOffTools(policy)),
    }
  }

  const { model, provider } = useChatProvider(modelId)

  if (!isCustomResearchModel(model) || !isDirectModelProvider(provider.id)) {
    throw createUnsupportedModelError(model.name)
  }

  return {
    selection: { providerId: provider.id, gatewayId: null, modelId: model.id },
    reasoning: resolveResearchReasoning(options.reasoning, {
      providerId: provider.id,
      model,
    }, getOffTools(policy)),
  }
}

function hasNativeSearch(selection: CustomResearchSelection): boolean {
  const { model } = getModel(selection.modelId)

  return !!model && hasNativeResearchSearch(model, selection.providerId)
}

function resolveSearch(
  input: CustomResearchSetupInput,
  available: ReadonlySet<ResearchSearchProvider>,
): ResearchSearchProvider {
  const provider = resolveResearchSearchProvider(
    input.options.searchProvider,
    available,
  )

  if (!provider) {
    throw createMissingKeyError(input.scope, {
      feature: 'Deep research with this model',
    }, {
      message: 'Deep research with this model needs a search key.',
      status: 400,
      why: 'No Exa or Brave Search key is saved for this account.',
      fix: 'Add one at /profile/keys → Search Providers, or pick a model with'
        + ' its own web search on the key of its provider.',
      link: '/profile/keys',
    })
  }

  return provider
}

/**
 * Checks everything that a run needs and estimates its price. The estimate
 * and the start share it, so a run can never start on terms that the start
 * card did not show.
 */
export async function resolveCustomResearchSetup(
  input: CustomResearchSetupInput,
): Promise<CustomResearchSetup> {
  const { brief, chatContext, db, isMock, options, scope } = input
  const { reasoning, selection } = await resolveModel(input)
  const keyProviderId = selection.gatewayId
    ? keyProviderIdForGateway(selection.gatewayId)
    : selection.providerId!

  assertModelTransferConsent(await readLegalConsent(
    scope.userId,
    db),
  selection,
  )

  const savedKeys = await listAvailableKeys({
    db,
    scope,
    providers: [
      keyProviderId as UsableKeyProviderId,
      ...RESEARCH_KEY_SEARCH_PROVIDERS,
      'typesafe',
    ],
  })
  const savedProviders = new Set<string>(savedKeys.map(key => key.provider))

  if (!isMock && !savedProviders.has(keyProviderId)) {
    const label = selection.gatewayId
      ? providerMeta[selection.gatewayId]?.label
      : providerMeta[selection.providerId!]?.label

    throw createMissingKeyError(scope, label ?? keyProviderId, {
      message: `${label ?? keyProviderId} API key not found.`,
      status: 401,
      why: 'No saved API key for this provider.',
      fix: 'Add the key at /profile/keys, then try again.',
      link: '/profile/keys',
    })
  }

  const availableSearchProviders: ResearchSearchProvider[] = [
    ...(isMock
      ? RESEARCH_KEY_SEARCH_PROVIDERS
      : [...savedProviders].filter(isResearchSearchProvider)),
    ...(hasNativeSearch(selection) ? ['native' as const] : []),
  ]
  const searchProvider = resolveSearch(
    input,
    new Set(availableSearchProviders),
  )
  const reachedLimit = savedKeys.find((key) => {
    return key.reachedLimit !== undefined
      && (key.provider === keyProviderId || key.provider === searchProvider)
  })?.reachedLimit

  if (!isMock && reachedLimit !== undefined) {
    throw createLimitReachedError(reachedLimit)
  }

  const caps = getResearchCaps(options.preset, searchProvider, reasoning)
  const searchLevel = searchProvider === 'exa'
    ? DEFAULT_EXA_SEARCH_LEVEL
    : null
  const config = useRuntimeConfig().public
  const nativeSearchPrice = resolveNativeSearchPrice(config, selection)
  const isHostedSearch = isHostedResearchSearch(
    searchProvider,
    selection.providerId,
  )
  const pricePerMillion = await resolveModelPricePerMillion(scope, selection)
  const tokenFamily = getResearchTokenFamily(selection)
  const estimate = estimateResearchCost({
    caps,
    searchProvider,
    isHostedSearch,
    searchLevel,
    rates: resolveExternalSearchRates(config),
    pageReadUsd: resolveExaPageReadUsd(config),
    nativeSearchPrice,
    pricePerMillion,
    brief,
    chatContext,
    tokenFamily,
    reasoning,
  })

  return {
    selection,
    keyProviderId,
    keyOwners: toResearchKeyOwners(savedKeys),
    searchProvider,
    availableSearchProviders,
    budget: {
      preset: options.preset,
      caps,
      pricePerMillion,
      searchLevel,
      estimate,
      ...(reasoning ? { reasoning } : {}),
      ...(isMock ? { mock: true as const } : {}),
    },
    minCostCapUsd: getMinimumResearchCostCapUsd({
      estimate,
      ...(isHostedSearch
        ? {
          firstRoundUsd: estimateNativeFirstRoundUsd({
            price: nativeSearchPrice,
            pricePerMillion,
            brief,
            tokenFamily,
            parallelSegments: RESEARCH_PARALLEL_SEGMENTS,
            reasoning,
          }),
        }
        : {}),
      writingReserveUsd: estimateResearchWritingReserveUsd({
        caps,
        pricePerMillion,
        brief,
        tokenFamily,
        reasoning,
      }),
    }),
  }
}

/** Refuses a cap that the user cannot mean or that buys no research. */
export function assertResearchCostCap(
  costCapUsd: number | null,
  setup: Pick<CustomResearchSetup, 'budget' | 'minCostCapUsd'>,
): void {
  if (costCapUsd === null) {
    if (setup.budget.estimate.highUsd === null) {
      return
    }

    throw createError({
      message: 'Set the most that this research may cost.',
      status: 400,
      why: 'The price of this run is known, so it needs a cost limit.',
    })
  }

  if (costCapUsd < setup.minCostCapUsd) {
    const minimum = setup.minCostCapUsd.toFixed(2)

    throw createError({
      message: 'This cost limit is too low.',
      status: 400,
      why: 'The report alone would use up the limit.',
      fix: `Set at least $${minimum}, or pick a cheaper model or fewer`
        + ' sources.',
    })
  }
}
