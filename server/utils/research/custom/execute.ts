import { withGatewayPrice } from '~~/server/utils/organizations/model-price'
import { isModelAllowed, loadOrganizationPolicy } from '~~/server/utils/organizations/policy'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { VapidKeys } from '~~/server/utils/push'
import type {
  ResearchEvidenceStore,
} from '~~/server/utils/research/custom/evidence'
import type { ResearchJobRow } from '~~/server/utils/research/custom/job'
import type {
  ResearchStepResult,
} from '~~/server/utils/research/custom/run-step'
import type {
  ResearchNativeSearch,
} from '~~/server/utils/research/custom/native-search'
import type {
  ResearchClientProvider,
  ResearchSearchClient,
} from '~~/server/utils/research/custom/search-provider'
import type { CustomResearchJob } from '~~/server/utils/research/custom/types.d'
import { createError } from 'evlog'
import { DEFAULT_EXA_SEARCH_LEVEL } from '#shared/utils/exa-search-level'
import {
  resolveExaPageReadUsd,
  resolveExternalSearchRates,
} from '~~/server/utils/ai/external-search-cost'
import {
  createBackgroundFeatureCheck,
} from '~~/server/utils/features/background'
import { hasUserLegalConsent } from '~~/server/utils/legal/consent'
import {
  createResearchEvidenceStore,
} from '~~/server/utils/research/custom/evidence'
import {
  createResearchSearchClient,
} from '~~/server/utils/research/custom/search-provider'
import { finishCustomResearch } from '~~/server/utils/research/custom/finish'
import { toCustomResearchJob } from '~~/server/utils/research/custom/job'
import {
  createMockResearchModel,
  createMockResearchSearchClient,
} from '~~/server/utils/research/custom/mock'
import { getResearchTokenFamily } from '~~/server/utils/research/custom/estimate'
import { SEARCH_USAGE_MODEL } from '~~/server/utils/keys/search-meter'
import { recordKeyError, recordKeyUsage } from '~~/server/utils/keys/usage'
import {
  resolveNativeSearchPrice,
} from '~~/server/utils/research/custom/native-price'
import {
  createNativeResearchSearch,
} from '~~/server/utils/research/custom/native-search'
import {
  resolveNativeResearchModel,
  resolveResearchModel,
  type ResearchModel,
} from '~~/server/utils/research/custom/model'
import { runResearchStep } from '~~/server/utils/research/custom/run-step'
import {
  isResearchReportStep,
} from '~~/server/utils/research/custom/step-names'
import {
  resolveExternalSearchScreener,
} from '~~/server/utils/search/injection-screening'
import { keyProviderIdForGateway } from '~~/server/utils/gateways/index'
import type { UsableKeyProviderId } from '~~/server/utils/keys/resolver'
import { resolveKey, spaceKeyScope } from '~~/server/utils/keys/resolver'
import { createMissingKeyError } from '~~/server/utils/keys/owner-copy'
import {
  createResearchKeyGoneError,
  findGoneResearchKey,
  researchKeyScope,
  toResearchKeyGonePayload,
} from '~~/server/utils/research/key-owners'

type DbClient = ReturnType<typeof useDb>

export const CUSTOM_RESEARCH_FLAG = 'research.custom'

const SEARCH_KEY_LABELS: Record<ResearchClientProvider, string> = {
  exa: 'Exa',
  brave: 'Brave Search',
  deepseek: 'DeepSeek',
  moonshotai: 'Moonshot AI',
}

export interface ExecuteCustomResearchStepInput {
  db: DbClient
  row: ResearchJobRow
  step: string
  vapid: VapidKeys
  waitUntil?: (promise: Promise<unknown>) => void
  signal?: AbortSignal
  logger?: LoggerLike
}

export function openResearchEvidence(jobId: string): ResearchEvidenceStore {
  return createResearchEvidenceStore(jobId, useFileStorage())
}

/** The mock answers in the format of Anthropic, whatever the model is. */
async function openNativeSearch(
  job: CustomResearchJob,
): Promise<ResearchNativeSearch> {
  const { budget, selection } = job

  return createNativeResearchSearch({
    providerId: budget.mock ? 'anthropic' : selection.providerId,
    model: budget.mock
      ? null
      : await resolveNativeResearchModel(
        selection,
        researchKeyScope(job),
        budget.reasoning,
      ),
    price: budget.mock
      ? { usd: 0, unit: 'search' }
      : resolveNativeSearchPrice(useRuntimeConfig().public, selection),
    pricePerMillion: budget.pricePerMillion,
    tokenFamily: getResearchTokenFamily(selection),
  })
}

/** `null` when the searches run inside the answers of the model. */
function getClientProvider(
  job: CustomResearchJob,
): ResearchClientProvider | null {
  const { searchProvider, selection } = job

  if (searchProvider !== 'native') {
    return searchProvider
  }

  return selection.providerId === 'deepseek'
    || selection.providerId === 'moonshotai'
    ? selection.providerId
    : null
}

function getModelKeyProvider(job: CustomResearchJob): UsableKeyProviderId {
  const { gatewayId, providerId } = job.selection

  return (gatewayId
    ? keyProviderIdForGateway(gatewayId)
    : providerId) as UsableKeyProviderId
}

/**
 * The first key that the work ahead needs and that is gone, `null` while all
 * are there. The report is written from the notes, so it needs no search key.
 */
async function findGoneKey(
  db: DbClient,
  job: CustomResearchJob,
  isWriting: boolean,
): Promise<UsableKeyProviderId | null> {
  if (job.budget.mock) {
    return null
  }

  const searchProvider = isWriting ? null : getClientProvider(job)

  return await findGoneResearchKey(db, job, [
    getModelKeyProvider(job),
    ...(searchProvider ? [searchProvider] : []),
  ])
}

/** A step says whose key is missing before it calls the model. */
async function openModel(
  input: ExecuteCustomResearchStepInput,
  job: CustomResearchJob,
): Promise<ResearchModel> {
  if (job.budget.mock) {
    return createMockResearchModel()
  }

  const goneProvider = await findGoneKey(
    input.db,
    job,
    isResearchReportStep(input.step),
  )

  if (goneProvider) {
    throw createResearchKeyGoneError(job, goneProvider)
  }

  return await resolveResearchModel(
    job.selection,
    researchKeyScope(job),
    input.logger,
    { reasoning: job.budget.reasoning },
  )
}

async function openSearchClient(
  input: ExecuteCustomResearchStepInput,
  job: CustomResearchJob,
): Promise<ResearchSearchClient | ResearchNativeSearch> {
  const { db, logger } = input
  const { budget } = job
  const scope = researchKeyScope(job)
  const provider = getClientProvider(job)

  if (!provider) {
    return await openNativeSearch(job)
  }

  if (budget.mock) {
    return createMockResearchSearchClient(provider)
  }

  const [key, screenResults] = await Promise.all([
    resolveKey({ db, scope, provider }),
    resolveExternalSearchScreener({ db, scope, logger }),
  ])

  if (!key && job.keyOwners) {
    throw createResearchKeyGoneError(job, provider)
  }

  if (!key) {
    const label = SEARCH_KEY_LABELS[provider]

    throw createMissingKeyError(scope, label, {
      message: `The ${label} API key is gone.`,
      status: 401,
      why: 'The key was deleted after the research started.',
      fix: 'Add the key at /profile/keys, then start the research again.',
    })
  }

  const config = useRuntimeConfig().public

  return createResearchSearchClient({
    provider,
    apiKey: await key.decrypt(),
    searchLevel: budget.searchLevel ?? DEFAULT_EXA_SEARCH_LEVEL,
    rates: resolveExternalSearchRates(config),
    nativeSearchUsd: resolveNativeSearchPrice(config, job.selection).usd,
    pageReadUsd: resolveExaPageReadUsd(config),
    screenResults,
    onSpent: (costUsd) => {
      return recordKeyUsage({
        scope,
        provider,
        ownerType: key.owner.type,
        model: SEARCH_USAGE_MODEL,
        cost: costUsd,
      }, db)
    },
    onFailed: (exception) => {
      return recordKeyError({
        scope,
        provider,
        ownerType: key.owner.type,
        model: SEARCH_USAGE_MODEL,
      }, exception, db)
    },
    logger,
  })
}

/**
 * Asked before every round: a run spends nothing more after the feature is
 * turned off or the consent is withdrawn, or after the organization of the
 * chat turned off deep research or the model.
 */
async function isRunAllowed(
  input: ExecuteCustomResearchStepInput,
  job: CustomResearchJob,
): Promise<boolean> {
  const { db, logger, row } = input
  const [isActive, hasConsent, policy] = await Promise.all([
    createBackgroundFeatureCheck({
      flag: CUSTOM_RESEARCH_FLAG,
      spaceId: job.organizationId,
      db,
      kv: useKV(),
      logger,
    }).isActiveForUser(row.userId),
    hasUserLegalConsent(row.userId, db),
    loadOrganizationPolicy(db, job.organizationId),
  ])

  if (!isActive || !hasConsent) {
    return false
  }

  return isModelAllowed(policy, await withGatewayPrice(
    policy,
    job.selection,
    spaceKeyScope(row.userId, job.organizationId),
    logger,
  ))
}

/**
 * Runs one step of a job that the caller has already matched to its token
 * and found active.
 */
export async function executeCustomResearchStep(
  input: ExecuteCustomResearchStepInput,
): Promise<ResearchStepResult> {
  const { db, logger, row, signal, step, vapid, waitUntil } = input
  const job = toCustomResearchJob(row)

  if (!job) {
    throw createError({
      message: 'This research job cannot run.',
      status: 409,
      why: 'The job has no custom research budget.',
    })
  }

  const evidence = openResearchEvidence(row.id)

  return await runResearchStep({
    db,
    job,
    step,
    evidence,
    signal,
    logger,
    getModel: () => openModel(input, job),
    getSearchClient: () => openSearchClient(input, job),
    isAllowed: () => isRunAllowed(input, job),
    findKeyError: async (phase) => {
      const goneProvider = await findGoneKey(db, job, phase === 'writing')

      return goneProvider ? toResearchKeyGonePayload(job, goneProvider) : null
    },
    finish: async (outcome, progress) => {
      await finishCustomResearch({
        db,
        row,
        evidence,
        outcome,
        progress,
        vapid,
        waitUntil,
        logger,
      })
    },
  })
}
