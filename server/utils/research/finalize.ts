import type { LanguageModelUsage } from 'ai'
import type { ChatErrorPayload } from '#shared/types/chat-errors.d'
import type { MessageUsage } from '#shared/types/message-usage.d'
import type {
  ResearchProviderId,
  ResearchTraceEntry,
  ResearchUsage,
} from '#shared/types/research.d'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { ulid } from 'ulid'
import * as schema from '~~/server/db/schema'
import {
  addResearchCostEstimateToUsage,
  buildMessageUsage,
} from '~~/server/utils/ai/message-usage'
import {
  mapResearchProviderError,
  normalizeChatError,
} from '~~/server/utils/chats/errors'
import { insertMessageWithPublicId } from '~~/server/utils/chats/insert-message'
import {
  exceptionMessage,
  exceptionSummary,
} from '~~/server/utils/evlog-attributes'
import { getHostedResearchProviderId } from '~~/server/utils/research/hosted-provider'
import { getResearchAdapter } from '~~/server/utils/research/adapters'
import { mockResearchAdapter } from '~~/server/utils/research/adapters/mock'
import { describeResearchAdapterException } from '~~/server/utils/research/adapter-error'
import { readApiKey } from '~~/server/utils/keys/resolver'
import { recordKeyUsage } from '~~/server/utils/keys/usage'
import {
  researchKeyScope,
  toResearchKeyGonePayload,
} from '~~/server/utils/research/key-owners'
import {
  buildResearchAssistantParts,
  notifyResearchReady,
} from '~~/server/utils/research/report-message'
import { logResearchRun } from '~~/server/utils/research/run-log'
import type { ResearchFinalResult } from '~~/server/utils/research/types.d'
import type { VapidKeys } from '~~/server/utils/push'
import type { KeyOwnerType } from '~~/server/utils/keys/owner-copy'
import { readKeyOwnerType } from '~~/server/utils/keys/owner-copy'

const OVERALL_CAP_MS = 90 * 60 * 1000

export type FinalizeResearchJobOutcome
  = | 'finalized'
    | 'already-finalized'
    | 'still-running'
    | 'failed'

export interface FinalizeResearchJobResult {
  outcome: FinalizeResearchJobOutcome
  currentStep?: ResearchTraceEntry
}

export interface FinalizeResearchJobInput {
  db: ReturnType<typeof useDb>
  job: typeof schema.researchJobs.$inferSelect
  vapid: VapidKeys
  waitUntil?: (promise: Promise<unknown>) => void
  logger: { set: (fields: Record<string, unknown>) => void }
}

export async function finalizeResearchJob(
  input: FinalizeResearchJobInput,
): Promise<FinalizeResearchJobResult> {
  const { db, job, logger } = input

  if (job.status === 'completed' && job.resultMessageId) {
    return { outcome: 'already-finalized' }
  }

  if (job.status === 'failed' || job.status === 'cancelled') {
    return { outcome: 'failed' }
  }

  const providerId = getHostedResearchProviderId(job)

  if (!providerId) {
    return { outcome: 'still-running' }
  }

  if (!job.providerJobId) {
    await markJobTerminal(input, 'failed', buildStartIncompleteError())

    return { outcome: 'failed' }
  }

  const scope = researchKeyScope(job)
  const apiKey = await readApiKey({
    scope,
    provider: providerId,
  })

  if (!apiKey) {
    await markJobTerminal(
      input,
      'failed',
      job.keyOwners
        ? toResearchKeyGonePayload(job, providerId)
        : buildKeyMissingError(providerId, job.organizationId !== null),
    )

    return { outcome: 'failed' }
  }

  const runtimeConfig = useRuntimeConfig()
  const useMockAdapter = runtimeConfig.researchMockEnabled
    && job.providerJobId.startsWith('mock_')
  const adapter = useMockAdapter
    ? mockResearchAdapter
    : getResearchAdapter(providerId)
  let statusResult

  try {
    statusResult = await adapter.status(job.providerJobId, apiKey)
  } catch (exception) {
    const exceptionDetails = describeResearchAdapterException(exception)

    // Without the message: a provider can repeat the request in it.
    logger.set({
      research: {
        phase: 'poll',
        jobId: job.id,
      },
      attributes: {
        research: {
          errorStatus: exceptionDetails.status,
          ...exceptionSummary(exception),
        },
      },
    })

    if (exceptionDetails.status === 404) {
      await markJobTerminal(
        input,
        'failed',
        buildProviderJobGoneError(providerId),
      )

      return { outcome: 'failed' }
    }

    if (exceptionDetails.status === 401 || exceptionDetails.status === 403) {
      await markJobTerminal(
        input,
        'failed',
        mapResearchProviderError({
          error: exception,
          providerId,
          keyOwner: await readKeyOwnerType(scope, providerId),
          code: 'provider-auth',
          message: 'The research provider rejected access to this job.',
        }),
      )

      return { outcome: 'failed' }
    }

    if (hasExceededOverallCap(job)) {
      await markJobTerminal(input, 'failed', buildTimeoutError())

      return { outcome: 'failed' }
    }

    await touchResearchJob(db, job.id)

    return { outcome: 'still-running' }
  }

  if (statusResult.status === 'running') {
    if (hasExceededOverallCap(job)) {
      try {
        await adapter.cancel(job.providerJobId, apiKey)
      } catch (exception) {
        const exceptionDetails = describeResearchAdapterException(exception)

        logger.set({
          research: {
            phase: 'timeout-cancel',
            jobId: job.id,
          },
          attributes: {
            research: {
              errorStatus: exceptionDetails.status,
              ...exceptionSummary(exception),
            },
          },
        })
      }

      await markJobTerminal(input, 'failed', buildTimeoutError())

      return { outcome: 'failed' }
    }

    await touchResearchJob(db, job.id)

    return { outcome: 'still-running', currentStep: statusResult.currentStep }
  }

  if (statusResult.status === 'cancelled') {
    await markJobTerminal(
      input,
      'cancelled',
      buildProviderCanceledError(),
    )

    return { outcome: 'failed' }
  }

  if (statusResult.status !== 'completed') {
    await markJobTerminal(
      input,
      'failed',
      buildProviderFailureError(
        providerId,
        statusResult.raw,
        await readKeyOwnerType(scope, providerId),
      ),
    )

    return { outcome: 'failed' }
  }

  let result: ResearchFinalResult

  try {
    result = await adapter.result(job.providerJobId, apiKey)
  } catch (exception) {
    const exceptionDetails = describeResearchAdapterException(exception)

    logger.set({
      research: {
        phase: 'result',
        jobId: job.id,
      },
      attributes: {
        research: {
          errorStatus: exceptionDetails.status,
          ...exceptionSummary(exception),
        },
      },
    })

    await touchResearchJob(db, job.id)

    return { outcome: 'still-running' }
  }

  const assistantPublicId = ulid()
  const durationMs = job.startedAt
    ? Date.now() - job.startedAt.getTime()
    : undefined

  const claimed = await db
    .update(schema.researchJobs)
    .set({
      status: 'completed',
      resultMessageId: assistantPublicId,
      usage: result.usage ?? null,
      completedAt: new Date(),
    })
    .where(and(
      eq(schema.researchJobs.id, job.id),
      isNull(schema.researchJobs.resultMessageId),
      inArray(schema.researchJobs.status, ['pending', 'running']),
    ))
    .returning({ id: schema.researchJobs.id })
    .get()

  if (!claimed) {
    return { outcome: 'already-finalized' }
  }

  const parts = buildResearchAssistantParts({
    text: result.reportText,
    sources: result.sources,
    trace: result.trace,
    metadata: {
      provider: job.provider,
      level: job.level,
      modelId: job.modelId,
      durationMs,
      usage: result.usage,
    },
  })
  const messageUsage = addResearchCostEstimateToUsage(
    buildMessageUsage(
      toLanguageModelUsage(result.usage),
      job.modelId,
      providerId,
    ),
    job.modelId,
  )

  try {
    await insertMessageWithPublicId({
      db,
      values: {
        chatId: job.chatId,
        role: 'assistant',
        parts,
        tools: [],
        reasoning: 'off',
        usage: messageUsage ?? null,
      },
      publicId: assistantPublicId,
    })

    await db.update(schema.chats)
      .set({ activityAt: new Date() })
      .where(eq(schema.chats.id, job.chatId))

    await notifyResearchReady({
      db,
      job,
      vapid: input.vapid,
      waitUntil: input.waitUntil,
    })
  } catch (exception) {
    await revertResearchJobCompletionClaim(db, job.id, assistantPublicId)

    logger.set({
      research: {
        phase: 'finalize-persist',
        jobId: job.id,
      },
      attributes: {
        research: {
          error: exceptionMessage(exception),
        },
      },
    })

    return { outcome: 'still-running' }
  }

  logger.set({
    research: {
      phase: 'finalize',
      jobId: job.id,
    },
    attributes: {
      research: {
        sources: result.sources.length,
        durationMs,
      },
    },
  })

  const costUsd = readUsageCostUsd(messageUsage)

  if (!useMockAdapter) {
    await recordKeyUsage({
      scope,
      provider: providerId,
      model: job.modelId,
      cost: costUsd ?? null,
      inputTokens: messageUsage?.inputTokens,
      outputTokens: messageUsage?.outputTokens,
      isEstimated: messageUsage?.costEstimated === true,
    }, db)
  }

  await logResearchRun(job, {
    outcome: 'completed',
    sourcesCited: result.sources.length,
    costUsd,
  }, input.waitUntil)

  return { outcome: 'finalized' }
}

function readUsageCostUsd(usage?: MessageUsage): number | undefined {
  const { inputCost, outputCost, totalCost } = usage ?? {}

  if (totalCost !== undefined) {
    return totalCost
  }

  return inputCost === undefined && outputCost === undefined
    ? undefined
    : (inputCost ?? 0) + (outputCost ?? 0)
}

async function markJobTerminal(
  input: FinalizeResearchJobInput,
  status: 'failed' | 'cancelled',
  error: ChatErrorPayload,
): Promise<void> {
  const { db, job, waitUntil } = input
  const ended = await db.update(schema.researchJobs)
    .set({
      status,
      error,
      completedAt: new Date(),
    })
    .where(and(
      eq(schema.researchJobs.id, job.id),
      inArray(schema.researchJobs.status, ['pending', 'running']),
    ))
    .returning({ id: schema.researchJobs.id })
    .get()

  if (ended) {
    await logResearchRun(job, {
      outcome: status === 'failed' ? 'failed' : 'canceled',
      errorCode: error.code,
    }, waitUntil)
  }
}

function hasExceededOverallCap(
  job: typeof schema.researchJobs.$inferSelect,
): boolean {
  const startedAt = job.startedAt?.getTime() ?? job.createdAt.getTime()

  return Date.now() - startedAt > OVERALL_CAP_MS
}

async function touchResearchJob(
  db: ReturnType<typeof useDb>,
  jobId: string,
): Promise<void> {
  await db.update(schema.researchJobs)
    .set({ updatedAt: new Date() })
    .where(and(
      eq(schema.researchJobs.id, jobId),
      inArray(schema.researchJobs.status, ['pending', 'running']),
    ))
}

async function revertResearchJobCompletionClaim(
  db: ReturnType<typeof useDb>,
  jobId: string,
  claimedResultMessageId: string,
): Promise<void> {
  await db.update(schema.researchJobs)
    .set({
      status: 'running',
      resultMessageId: null,
      completedAt: null,
    })
    .where(and(
      eq(schema.researchJobs.id, jobId),
      eq(schema.researchJobs.status, 'completed'),
      eq(schema.researchJobs.resultMessageId, claimedResultMessageId),
    ))
}

// ResearchUsage only carries flat token totals (no provider token-detail
// breakdown), so this fills in the shape buildMessageUsage() expects from a
// normal streamText() usage object. Returns all-undefined when the job never
// captured usage — buildMessageUsage() treats that as incomplete and omits
// usage entirely, the same as an aborted normal-chat generation.
function toLanguageModelUsage(usage?: ResearchUsage): LanguageModelUsage {
  return {
    inputTokens: usage?.inputTokens,
    inputTokenDetails: {
      noCacheTokens: undefined,
      cacheReadTokens: undefined,
      cacheWriteTokens: undefined,
    },
    outputTokens: usage?.outputTokens,
    outputTokenDetails: {
      textTokens: undefined,
      reasoningTokens: undefined,
    },
    totalTokens: usage?.totalTokens,
  }
}

function buildStartIncompleteError(): ChatErrorPayload {
  return normalizeChatError({
    error: new Error('Research job has no provider job id'),
    code: 'research-start-failed',
    message: 'The research job never started with the provider.',
  })
}

function buildKeyMissingError(
  providerId: ResearchProviderId,
  isInOrganization: boolean,
): ChatErrorPayload {
  return normalizeChatError({
    error: new Error('Research API key not found'),
    code: 'provider-auth',
    providerId,
    keyOwner: isInOrganization ? 'organization' : 'user',
    message: 'The saved API key for this provider could not be found.',
  })
}

function buildTimeoutError(): ChatErrorPayload {
  return normalizeChatError({
    error: new Error('Research run exceeded the maximum allowed time'),
    code: 'research-timeout',
  })
}

function buildProviderJobGoneError(
  providerId: ResearchProviderId,
): ChatErrorPayload {
  return normalizeChatError({
    error: new Error('The research job no longer exists at the provider'),
    code: 'provider-unavailable',
    providerId,
    why: 'The research provider could not find this job anymore.',
  })
}

function buildProviderCanceledError(): ChatErrorPayload {
  return normalizeChatError({
    error: new Error('The research job was canceled by the provider'),
    code: 'research-cancelled',
  })
}

function buildProviderFailureError(
  providerId: ResearchProviderId,
  raw: unknown,
  keyOwner: KeyOwnerType,
): ChatErrorPayload {
  const reason = extractProviderFailureReason(providerId, raw)

  return normalizeChatError({
    error: new Error(
      reason || 'The research provider did not complete the run.',
    ),
    code: 'provider-unavailable',
    providerId,
    keyOwner,
    why: reason,
  })
}

function extractProviderFailureReason(
  providerId: ResearchProviderId,
  raw: unknown,
): string | undefined {
  if (providerId !== 'openai' || !raw || typeof raw !== 'object') {
    return undefined
  }

  const details = (raw as Record<string, unknown>).incomplete_details

  if (!details || typeof details !== 'object') {
    return undefined
  }

  const reason = (details as Record<string, unknown>).reason

  return typeof reason === 'string' ? reason : undefined
}
