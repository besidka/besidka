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
import { finishCustomResearch } from '~~/server/utils/research/custom/finish'
import { toCustomResearchJob } from '~~/server/utils/research/custom/job'
import {
  createMockResearchModel,
  createMockResearchSearchClient,
} from '~~/server/utils/research/custom/mock'
import { getResearchTokenFamily } from '~~/server/utils/research/custom/estimate'
import {
  createNativeResearchSearch,
  resolveNativeResearchSearchUsd,
} from '~~/server/utils/research/custom/native-search'
import { resolveResearchModel } from '~~/server/utils/research/custom/model'
import { runResearchStep } from '~~/server/utils/research/custom/run-step'
import {
  createResearchSearchClient,
} from '~~/server/utils/research/custom/search-provider'
import {
  resolveExternalSearchScreener,
} from '~~/server/utils/search/injection-screening'

type DbClient = ReturnType<typeof useDb>

export const CUSTOM_RESEARCH_FLAG = 'research.custom'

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

async function openSearchClient(
  input: ExecuteCustomResearchStepInput,
  job: CustomResearchJob,
): Promise<ResearchSearchClient | ResearchNativeSearch> {
  const { db, logger } = input
  const { budget, searchProvider, userId } = job

  if (searchProvider === 'native') {
    return createNativeResearchSearch({
      perSearchUsd: budget.mock
        ? 0
        : resolveNativeResearchSearchUsd(useRuntimeConfig().public),
      pricePerMillion: budget.pricePerMillion,
      tokenFamily: getResearchTokenFamily(job.selection),
    })
  }

  if (budget.mock) {
    return createMockResearchSearchClient(searchProvider)
  }

  const [key, screenResults] = await Promise.all([
    db.query.keys.findFirst({
      where: { userId, provider: searchProvider },
      columns: { apiKey: true },
    }),
    resolveExternalSearchScreener({ db, userId, logger }),
  ])

  if (!key?.apiKey) {
    const label = searchProvider === 'exa' ? 'Exa' : 'Brave Search'

    throw createError({
      message: `The ${label} API key is gone.`,
      status: 401,
      why: 'The key was deleted after the research started.',
      fix: 'Add the key at /profile/keys, then start the research again.',
    })
  }

  const config = useRuntimeConfig().public

  return createResearchSearchClient({
    provider: searchProvider,
    apiKey: await useDecryptText(key.apiKey),
    searchLevel: budget.searchLevel ?? DEFAULT_EXA_SEARCH_LEVEL,
    rates: resolveExternalSearchRates(config),
    pageReadUsd: resolveExaPageReadUsd(config),
    screenResults,
    logger,
  })
}

/**
 * Asked before every round: a run spends nothing more after the feature is
 * turned off or the consent is withdrawn.
 */
async function isRunAllowed(
  input: ExecuteCustomResearchStepInput,
): Promise<boolean> {
  const { db, logger, row } = input
  const [isActive, hasConsent] = await Promise.all([
    createBackgroundFeatureCheck({
      flag: CUSTOM_RESEARCH_FLAG,
      db,
      kv: useKV(),
      logger,
    }).isActiveForUser(row.userId),
    hasUserLegalConsent(row.userId, db),
  ])

  return isActive && hasConsent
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
    getModel: async () => {
      return job.budget.mock
        ? createMockResearchModel()
        : await resolveResearchModel(job.selection, job.userId, logger)
    },
    getSearchClient: () => openSearchClient(input, job),
    isAllowed: () => isRunAllowed(input),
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
