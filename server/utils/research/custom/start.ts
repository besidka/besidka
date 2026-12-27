import { and, eq, inArray } from 'drizzle-orm'
import { ulid } from 'ulid'
import type { UIMessage } from 'ai'
import type { RequestEvent } from 'nuxt/server'
import { createError } from 'evlog'
import type { ResearchAnswer, ResearchJobView } from '#shared/types/research.d'
import type {
  CustomResearchStartOptions,
  ResearchPreset,
} from '#shared/types/research-custom.d'
import type { LoggerLike } from '~~/server/utils/files/logger'
import * as schema from '~~/server/db/schema'
import { normalizeChatError } from '~~/server/utils/chats/errors'
import { requireFeature } from '~~/server/utils/features/guards'
import { buildResearchBrief } from '~~/server/utils/research/custom/brief'
import {
  clearResearchEvidence,
} from '~~/server/utils/research/custom/finish'
import {
  CUSTOM_RESEARCH_FLAG,
  openResearchEvidence,
} from '~~/server/utils/research/custom/execute'
import {
  runResearchLocally,
} from '~~/server/utils/research/custom/local-runner'
import {
  assertResearchCostCap,
  resolveCustomResearchSetup,
  type CustomResearchSetup,
} from '~~/server/utils/research/custom/setup'
import { createResearchStepToken } from '~~/server/utils/research/custom/token'
import {
  createResearchWorkflowMissingError,
  getResearchWorkflow,
  startResearchWorkflow,
} from '~~/server/utils/research/custom/workflow'
import {
  ACTIVE_RESEARCH_JOB_STATUSES,
  assertResearchJobCapacity,
  claimResearchJob,
  getUserMessageText,
  normalizeResearchAnswers,
} from '~~/server/utils/research/job-claim'
import { toResearchJobView } from '~~/server/utils/research/job-view'
import { logResearchRun } from '~~/server/utils/research/run-log'
import { readResearchRuntime } from '~~/server/utils/research/runtime'
import { resolveRequestOrigin } from '~~/server/utils/request-public-origin'
import { spaceKeyScope } from '~~/server/utils/keys/resolver'
import type { SpaceId } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

const { researchJobs } = schema

export interface CustomResearchRequest {
  db: DbClient
  event: RequestEvent
  logger: LoggerLike
  userId: number
  /** The space of the chat. */
  organizationId: SpaceId
  model: string
  options: CustomResearchStartOptions
  messageParts: UIMessage['parts']
  answers?: ResearchAnswer[]
  /** The end of the chat before the message, none in a new chat. */
  chatContext?: string
}

export interface PreparedCustomResearch {
  setup: CustomResearchSetup
  brief: string
  answers: ResearchAnswer[] | null
  costCapUsd: number | null
}

export async function requireCustomResearch(
  event: RequestEvent,
  preset: ResearchPreset,
  spaceId: SpaceId,
): Promise<void> {
  await requireFeature(event, CUSTOM_RESEARCH_FLAG, spaceId)

  if (preset === 'max') {
    await requireFeature(event, `${CUSTOM_RESEARCH_FLAG}.max`, spaceId)
  }
}

export function isResearchMockTopic(topic: string): boolean {
  return Boolean(useRuntimeConfig().researchMockEnabled)
    && topic.trim().toLowerCase().startsWith('mock:')
}

function canRunLocally(isMock: boolean): boolean {
  return import.meta.dev || isMock
}

/**
 * Checks all that can stop a run, before anything is written: a message that
 * starts nothing must not end up in the chat.
 */
export async function prepareCustomResearch(
  input: Omit<CustomResearchRequest, 'logger'> & { logger?: LoggerLike },
): Promise<PreparedCustomResearch> {
  const { db, event, logger, options, userId } = input

  await requireCustomResearch(event, options.preset, input.organizationId)

  const topic = getUserMessageText(input.messageParts)

  if (!topic) {
    throw createError({
      message: 'Write what to research first.',
      status: 400,
      why: 'The message has no text.',
    })
  }

  if (input.messageParts.some(part => part.type !== 'text')) {
    throw createError({
      message: 'Deep research only supports text-only prompts for now.',
      status: 400,
      why: 'The message included attachments, which a run does not read.',
      fix: 'Remove the attachments and send your research request again.',
    })
  }

  const isMock = isResearchMockTopic(topic)

  if (!getResearchWorkflow() && !canRunLocally(isMock)) {
    throw createResearchWorkflowMissingError()
  }

  const answers = normalizeResearchAnswers(input.answers)
  const brief = buildResearchBrief(topic, answers)
  const setup = await resolveCustomResearchSetup({
    db,
    scope: spaceKeyScope(userId, input.organizationId, 'research'),
    modelId: input.model,
    options,
    brief,
    chatContext: input.chatContext,
    isMock,
    logger,
  })

  if (
    options.searchProvider
    && setup.searchProvider !== options.searchProvider
  ) {
    throw createError({
      message: 'The search key for this research is gone.',
      status: 400,
      why: 'The search provider that you confirmed has no saved key.',
      fix: 'Open the start card again to see the new price.',
    })
  }

  assertResearchCostCap(options.costCapUsd, setup)
  await assertResearchJobCapacity(db, userId)

  return { setup, brief, answers, costCapUsd: options.costCapUsd }
}

async function launch(
  input: CustomResearchRequest & { prepared: PreparedCustomResearch },
  jobId: string,
  origin: string,
): Promise<void> {
  const { db, event, logger, prepared } = input
  const { token, hash } = await createResearchStepToken()
  const workflow = getResearchWorkflow()
  const instanceId = workflow ? ulid() : null

  const evidence = openResearchEvidence(jobId)

  await evidence.writeBrief(prepared.brief)

  if (input.chatContext) {
    await evidence.writeChatContext(input.chatContext)
  }

  const started = await db
    .update(researchJobs)
    .set({
      status: 'running',
      startedAt: new Date(),
      stepTokenHash: hash,
      workflowInstanceId: instanceId,
    })
    .where(and(
      eq(researchJobs.id, jobId),
      inArray(researchJobs.status, ACTIVE_RESEARCH_JOB_STATUSES),
    ))
    .returning({ id: researchJobs.id })

  if (started.length === 0) {
    await clearResearchEvidence(evidence, jobId, logger)

    return
  }

  if (workflow && instanceId) {
    await startResearchWorkflow(workflow, instanceId, { jobId, token, origin })

    return
  }

  const { vapid, waitUntil } = readResearchRuntime(event)
  const run = runResearchLocally({ db, jobId, vapid, waitUntil })

  if (waitUntil) {
    waitUntil(run)
  }
}

/** Creates the job of a prepared run and hands it to the background Worker. */
export async function startCustomResearch(
  input: CustomResearchRequest & {
    prepared: PreparedCustomResearch
    chatId: string
    userMessageId: string
  },
): Promise<{ job: ResearchJobView }> {
  const { db, event, logger, prepared, userId } = input
  const { setup } = prepared
  const origin = resolveRequestOrigin(event)

  const { id: jobId } = await claimResearchJob(db, {
    chatId: input.chatId,
    organizationId: input.organizationId,
    userId,
    userMessageId: input.userMessageId,
    provider: setup.keyProviderId,
    level: setup.budget.preset,
    modelId: setup.selection.modelId,
    gatewayId: setup.selection.gatewayId,
    keyOwners: setup.keyOwners,
    origin,
    answers: prepared.answers,
    engine: 'custom',
    searchProvider: setup.searchProvider,
    budget: setup.budget,
    costCapUsd: prepared.costCapUsd,
  })

  logger.set({
    feature: 'custom-research',
    research: { phase: 'start', jobId, level: setup.budget.preset },
    attributes: {
      research: {
        provider: setup.keyProviderId,
        modelId: setup.selection.modelId,
        searchProvider: setup.searchProvider,
        costCapUsd: prepared.costCapUsd,
        isMock: Boolean(setup.budget.mock),
      },
    },
  })

  try {
    await launch(input, jobId, origin)
  } catch (exception) {
    const error = normalizeChatError({
      error: exception,
      event,
      code: 'research-start-failed',
      message: 'Could not start the research job.',
    })

    const failed = await db
      .update(researchJobs)
      .set({ status: 'failed', error, completedAt: new Date() })
      .where(and(
        eq(researchJobs.id, jobId),
        inArray(researchJobs.status, ACTIVE_RESEARCH_JOB_STATUSES),
      ))
      .returning()
      .get()

    if (failed) {
      await logResearchRun(failed, {
        outcome: 'failed',
        errorCode: error.code,
      })
    }

    await clearResearchEvidence(openResearchEvidence(jobId), jobId, logger)

    throw createError({ ...error })
  }

  const row = await db.query.researchJobs.findFirst({ where: { id: jobId } })

  if (!row) {
    throw createError({
      message: 'The research job could not be found.',
      status: 404,
      why: 'The research job was removed before it could start.',
    })
  }

  return { job: toResearchJobView(row) }
}
