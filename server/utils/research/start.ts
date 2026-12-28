import {
  assertFeatureGroupAllowed,
  assertModelAllowed,
  loadKeyScopePolicy,
} from '~~/server/utils/organizations/policy'
import type { UIMessage } from 'ai'
import type { RequestEvent } from 'nuxt/server'
import type { Model } from '#shared/types/providers.d'
import type {
  ResearchAnswer,
  ResearchJobView,
  ResearchProviderId,
  ResearchUsage,
} from '#shared/types/research.d'
import { getModel } from '#shared/utils/model'
import { getModelResearch } from '#shared/utils/research'
import { createError } from 'evlog'
import { and, eq, inArray } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { assertModelNotDeprecated } from '~~/server/utils/chats/deprecated-model'
import { mapResearchProviderError } from '~~/server/utils/chats/errors'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import { resolveRequestOrigin } from '~~/server/utils/request-public-origin'
import { buildResearchAssistModelInstance } from '~~/server/utils/research/assist-model'
import { getResearchAdapter } from '~~/server/utils/research/adapters'
import { mockResearchAdapter } from '~~/server/utils/research/adapters/mock'
import {
  ACTIVE_RESEARCH_JOB_STATUSES,
  assertResearchJobCapacity,
  claimResearchJob,
  getUserMessageText,
  normalizeResearchAnswers,
} from '~~/server/utils/research/job-claim'
import type { KeyOwner, KeyScope } from '~~/server/utils/keys/resolver'
import {
  pinKeyScope,
  resolveKey,
  spaceKeyScope,
} from '~~/server/utils/keys/resolver'
import { recordKeyError } from '~~/server/utils/keys/usage'
import { rewriteResearchBrief } from '~~/server/utils/research/clarify'
import { toResearchJobView } from '~~/server/utils/research/job-view'
import { logResearchRun } from '~~/server/utils/research/run-log'
import type { ResearchAdapter } from '~~/server/utils/research/types.d'
import type { ResearchUsageJob } from '~~/server/utils/research/usage'
import { recordResearchUsage } from '~~/server/utils/research/usage'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import {
  createMissingKeyError,
  readKeyOwnerType,
} from '~~/server/utils/keys/owner-copy'

export interface StartResearchJobInput {
  db: ReturnType<typeof useDb>
  event: RequestEvent
  logger: { set: (fields: Record<string, unknown>) => void }
  userId: number
  chat: {
    id: string
    slug: string
    projectId: string | null
    organizationId: SpaceId
  }
  userMessage: {
    id: string
    parts: UIMessage['parts']
  }
  model: string
  answers?: ResearchAnswer[]
  /** The end of the chat before the message, none in a new chat. */
  chatContext?: string
}

export interface StartResearchJobResult {
  job: ResearchJobView
}

export interface ResolveResearchStartContextInput {
  scope: KeyScope
  model: string
}

export interface ResearchStartContext {
  provider: { id: string, name: string }
  model: Model
  research: NonNullable<ReturnType<typeof getModelResearch>>
  supportedProviderId: ResearchProviderId
  apiKey: string
  keyOwnerType: KeyOwner['type']
}

export async function resolveResearchStartContext(
  input: ResolveResearchStartContextInput,
): Promise<ResearchStartContext> {
  const { model, provider } = getModel(input.model)

  if (!model || !provider) {
    throw createError({
      message: 'Please select a model to continue.',
      status: 400,
      why: 'The selected model is not supported by any provider.',
      fix: 'Select a different model and try again.',
    })
  }

  assertModelNotDeprecated(model)

  const policy = await loadKeyScopePolicy(useDb(), input.scope)

  assertFeatureGroupAllowed(policy, 'research')
  assertModelAllowed(policy, { modelId: model.id })

  const research = getModelResearch(model)
  const supportedProviderId = toSupportedResearchProviderId(provider.id)

  if (!research || !supportedProviderId) {
    throw createError({
      message: 'This model does not support deep research.',
      status: 400,
      why: 'The selected model has no deep research capability.',
      fix: 'Select one of the dedicated deep research models.',
    })
  }

  const key = await resolveKey({
    scope: input.scope,
    provider: supportedProviderId,
  })

  if (!key) {
    throw createMissingKeyError(input.scope, provider.name, {
      message: `${provider.name} API key not found.`,
      status: 401,
      why: 'No saved API key for this provider.',
      fix: `Add your ${provider.name} API key in settings, then try again.`,
    })
  }

  return {
    provider,
    model,
    research,
    supportedProviderId,
    apiKey: await key.decrypt(),
    keyOwnerType: key.owner.type,
  }
}

export async function startResearchJobForChat(
  input: StartResearchJobInput,
): Promise<StartResearchJobResult> {
  const { organizationId } = input.chat
  const spaceScope = spaceKeyScope(input.userId, organizationId, 'research')

  input.logger.set({ feature: 'deep-research' })

  const {
    model, research, supportedProviderId, apiKey, keyOwnerType,
  } = await resolveResearchStartContext({
    scope: spaceScope,
    model: input.model,
  })

  const keyOwners = { [supportedProviderId]: keyOwnerType }
  const scope = pinKeyScope(spaceScope, keyOwners)

  await assertResearchJobCapacity(input.db, input.userId)

  const answers = normalizeResearchAnswers(input.answers)

  // Server-derived, never client input — captured at start (not from
  // runtimeConfig.public.baseUrl) because every preview deployment shares
  // one baseUrl while each PR is served on a distinct hostname; the cron
  // sweep that finalizes this job later has no request context of its own,
  // so this is the only reliable origin signal for push delivery scoping
  // (issue #3). See server/utils/push.ts sendPushNotificationToUser.
  let origin: string | undefined

  try {
    origin = resolveRequestOrigin(input.event)
  } catch (exception) {
    void exception
    origin = undefined
  }

  const job = await claimResearchJob(input.db, {
    chatId: input.chat.id,
    organizationId,
    userId: input.userId,
    userMessageId: input.userMessage.id,
    provider: supportedProviderId,
    level: research.tier,
    modelId: model.id,
    keyOwners,
    origin,
    answers,
  })

  const topic = getUserMessageText(input.userMessage.parts)
  const runtimeConfig = useRuntimeConfig()
  const useMockAdapter = runtimeConfig.researchMockEnabled
    && topic.trim().toLowerCase().startsWith('mock:')
  const adapter = useMockAdapter
    ? mockResearchAdapter
    : getResearchAdapter(supportedProviderId)

  try {
    const brief = useMockAdapter
      ? topic
      : await rewriteResearchBrief({
        instance: await buildResearchAssistModelInstance(
          scope,
          supportedProviderId,
          research.assistModel,
        ),
        topic,
        answers: answers ?? [],
        chatContext: input.chatContext,
      })

    const started = await adapter.start({
      apiKey,
      modelId: model.id,
      tier: research.tier,
      maxToolCalls: research.maxToolCalls,
      brief,
    }).catch(async (exception: unknown) => {
      await recordKeyError({
        scope,
        provider: supportedProviderId,
        model: model.id,
      }, exception, input.db)

      throw exception
    })
    const startedAt = new Date()
    const startedJob = {
      userId: input.userId,
      organizationId,
      keyOwners,
      engine: null,
      provider: supportedProviderId,
      modelId: model.id,
      providerJobId: started.providerJobId,
    }

    let claimed: { id: string } | undefined

    try {
      claimed = await input.db.update(schema.researchJobs)
        .set({
          providerJobId: started.providerJobId,
          status: started.status,
          startedAt,
        })
        .where(and(
          eq(schema.researchJobs.id, job.id),
          inArray(schema.researchJobs.status, ACTIVE_RESEARCH_JOB_STATUSES),
        ))
        .returning({ id: schema.researchJobs.id })
        .get()
    } catch (updateException) {
      await cancelStartedProviderJob({
        db: input.db,
        adapter,
        job: startedJob,
        apiKey,
        logger: input.logger,
      })

      throw updateException
    }

    if (!claimed) {
      await cancelStartedProviderJob({
        db: input.db,
        adapter,
        job: startedJob,
        apiKey,
        logger: input.logger,
      })

      const currentJob = await input.db.query.researchJobs.findFirst({
        where: { id: job.id },
      })

      if (!currentJob) {
        throw createError({
          message: 'The research job could not be found.',
          status: 404,
          why: 'The research job was removed before it could start.',
        })
      }

      input.logger.set({
        research: {
          phase: 'start',
          jobId: job.id,
          status: currentJob.status,
        },
        attributes: {
          research: {
            note: 'job left the active state before the provider job'
              + ' could be stored',
          },
        },
      })

      return { job: toResearchJobView(currentJob) }
    }

    input.logger.set({
      research: {
        phase: 'start',
        jobId: job.id,
        level: research.tier,
        status: started.status,
      },
      attributes: {
        research: {
          provider: supportedProviderId,
          modelId: model.id,
        },
      },
    })

    return {
      job: {
        publicId: job.id,
        status: started.status,
        provider: supportedProviderId,
        level: research.tier,
        modelId: model.id,
        startedAt: startedAt.getTime(),
        error: null,
        resultMessageId: null,
        userMessageId: input.userMessage.id,
        answers,
      },
    }
  } catch (exception) {
    const chatError = mapResearchProviderError({
      error: exception,
      providerId: supportedProviderId,
      keyOwner: await readKeyOwnerType(scope, supportedProviderId),
      event: input.event,
      code: 'research-start-failed',
      message: 'Could not start the research job.',
    })

    const failed = await input.db.update(schema.researchJobs)
      .set({
        status: 'failed',
        error: chatError,
        completedAt: new Date(),
      })
      .where(and(
        eq(schema.researchJobs.id, job.id),
        inArray(schema.researchJobs.status, ACTIVE_RESEARCH_JOB_STATUSES),
      ))
      .returning()
      .get()

    if (failed) {
      await logResearchRun(failed, {
        outcome: 'failed',
        errorCode: chatError.code,
      })
    }

    input.logger.set({
      research: {
        phase: 'start',
        jobId: job.id,
      },
      attributes: {
        research: {
          errorCode: chatError.code,
        },
      },
    })

    throw createError({ ...chatError })
  }
}

/**
 * Stops a run that the job in the database does not know of. A refusal is
 * only logged, and the run counts, because the provider has started it.
 */
async function cancelStartedProviderJob(input: {
  db: StartResearchJobInput['db']
  adapter: ResearchAdapter
  job: ResearchUsageJob & { providerJobId: string }
  apiKey: string
  logger: StartResearchJobInput['logger']
}): Promise<void> {
  const { adapter, apiKey, db, job, logger } = input
  let usage: ResearchUsage | undefined

  try {
    usage = await adapter.cancel(job.providerJobId, apiKey)
  } catch (exception) {
    logger.set({
      research: {
        phase: 'start-cancel',
        providerJobId: job.providerJobId,
      },
      attributes: {
        research: exceptionSummary(exception),
      },
    })
  }

  await recordResearchUsage(db, job, usage)
}

function toSupportedResearchProviderId(
  providerId: string,
): ResearchProviderId | undefined {
  if (providerId !== 'openai' && providerId !== 'google') {
    return undefined
  }

  return providerId
}
