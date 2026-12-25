import { createRequestLogger } from 'evlog'
import type { ResearchProgress } from '#shared/types/research-custom.d'
import type { ResearchJobRow } from '~~/server/utils/research/custom/job'
import { getKnownResearchCostUsd } from '~~/server/utils/research/custom/budget'
import { emitScheduledJobEvent } from '~~/server/utils/scheduled-job-logger'

export const RESEARCH_RUN_LOG_PATH = '/internal/research/run'

export interface ResearchRunEnd {
  outcome: 'completed' | 'failed' | 'canceled'
  /** Only a custom run counts its sources, searches and page reads. */
  progress?: ResearchProgress | null
  /** The sources that the report cites. */
  sourcesCited?: number
  /** The cost of a hosted run. A custom run has it in `progress`. */
  costUsd?: number
  errorCode?: string
}

type WaitUntil = (promise: Promise<unknown>) => void

type ResearchRunLogRow = Pick<
  ResearchJobRow,
  | 'id'
  | 'userId'
  | 'provider'
  | 'gatewayId'
  | 'modelId'
  | 'level'
  | 'engine'
  | 'searchProvider'
  | 'budget'
  | 'providerJobId'
  | 'startedAt'
>

function readRunCost(
  progress: ResearchProgress,
): { costUsd?: number, isCostPartial: boolean } {
  const costUsd = getKnownResearchCostUsd(progress)
  const isCostPartial = progress.hasUnknownCost

  return isCostPartial && costUsd === 0
    ? { isCostPartial }
    : { costUsd, isCostPartial }
}

/**
 * What one ended run used, for the `attributes.researchRun` log field. Never
 * the question, a search query, an address or a title.
 */
export function buildResearchRunLog(
  row: ResearchRunLogRow,
  end: ResearchRunEnd,
  now: number = Date.now(),
) {
  const { costUsd, errorCode, outcome, progress, sourcesCited } = end

  return {
    outcome,
    engine: row.engine ?? 'provider',
    provider: row.provider,
    ...(row.gatewayId ? { gateway: row.gatewayId } : {}),
    model: row.modelId,
    level: row.level,
    searchProvider: row.searchProvider ?? 'native',
    ...(row.startedAt ? { durationMs: now - row.startedAt.getTime() } : {}),
    ...(progress
      ? {
        sourcesFound: progress.sources,
        searches: progress.searchCalls,
        pageReads: progress.pageReads,
        ...readRunCost(progress),
      }
      : {}),
    ...(sourcesCited === undefined ? {} : { sourcesCited }),
    ...(costUsd === undefined ? {} : { costUsd }),
    ...(errorCode ? { errorCode } : {}),
    isMock: Boolean(
      row.budget?.mock || row.providerJobId?.startsWith('mock_'),
    ),
  }
}

/** Undefined outside of a request, for example in a cron job. */
function readRequestWaitUntil(): WaitUntil | undefined {
  try {
    const context = useEvent().context.cloudflare?.context

    return context?.waitUntil?.bind(context)
  } catch {
    return undefined
  }
}

/**
 * Writes one event of its own for a run that ended, custom or hosted. The
 * event of the request cannot hold it: a sweep or a bulk delete ends several
 * runs in one request. Call it only after the change of the job's status is
 * saved, so each run is counted once. Never throws. The event goes to Axiom
 * in the background, so a slow Axiom never holds the request of a user.
 */
export async function logResearchRun(
  row: ResearchRunLogRow,
  end: ResearchRunEnd,
  waitUntil: WaitUntil | undefined = readRequestWaitUntil(),
): Promise<void> {
  const logger = createRequestLogger({
    method: 'JOB',
    path: RESEARCH_RUN_LOG_PATH,
    requestId: `research-run-${row.id}`,
  })

  logger.set({
    userId: row.userId,
    operation: 'research-run',
    research: { phase: 'end', jobId: row.id, status: end.outcome },
    attributes: { researchRun: buildResearchRunLog(row, end) },
  })

  const shipping = emitScheduledJobEvent(logger, 200)

  if (waitUntil) {
    waitUntil(shipping)

    return
  }

  await shipping
}
