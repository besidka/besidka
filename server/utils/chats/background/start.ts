import type { RequestEvent } from 'nuxt/server'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { BackgroundRunRow } from '~~/server/utils/chats/background/runs'
import { ulid } from 'ulid'
import {
  CHAT_BACKGROUND_MAX_ROUNDS,
  RESEARCH_ADVANCE_STEP,
} from '#shared/utils/research-workflow-protocol'
import { advanceBackgroundRun } from '~~/server/utils/chats/background/advance'
import {
  hasBackgroundRunCapacity,
  insertBackgroundRun,
  endBackgroundRun,
} from '~~/server/utils/chats/background/runs'
import { executeBackgroundStep } from '~~/server/utils/chats/background/step'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { createResearchStepToken } from '~~/server/utils/research/custom/token'
import {
  getResearchWorkflow,
  startResearchWorkflow,
} from '~~/server/utils/research/custom/workflow'
import { readResearchRuntime } from '~~/server/utils/research/runtime'

type DbClient = ReturnType<typeof useDb>

export interface StartBackgroundRunInput {
  event: RequestEvent
  db: DbClient
  userId: number
  chatId: string
  messageId: string
  sourceRunId: string
  round: number
  /** `disconnect` still has a step to finish, `round-end` is stored. */
  origin: 'disconnect' | 'round-end'
  startCostUsd: number | null
  costLimitUsd: number
  appOrigin: string
  timeZone?: string
  logger: LoggerLike
}

/** What a nested request needs of the platform of this one. */
export function readPlatformContext(
  event: Pick<RequestEvent, 'context'>,
): Record<string, unknown> {
  const { cf, cloudflare } = event.context as {
    cf?: unknown
    cloudflare?: unknown
  }

  return { cf, cloudflare }
}

function wait(seconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, seconds * 1000)
  })
}

/**
 * Takes the place of the Worker in `nuxt dev` and in the local Workers
 * runtime, as `runResearchLocally` does for deep research.
 */
export async function runBackgroundLocally(
  input: Pick<StartBackgroundRunInput, 'event' | 'db' | 'logger'>,
  id: string,
): Promise<void> {
  const { db, event } = input
  const runtime = readResearchRuntime(event)

  async function readRun(): Promise<BackgroundRunRow | null> {
    const run = await db.query.chatBackgroundRuns.findFirst({
      where: { id, status: { in: ['handover', 'waiting', 'running'] } },
    })

    return run ?? null
  }

  for (let round = 1; round <= CHAT_BACKGROUND_MAX_ROUNDS; round += 1) {
    const run = await readRun()

    if (!run) {
      return
    }

    const plan = await advanceBackgroundRun({
      db,
      run,
      isFeatureActive: true,
      runtime,
    })

    if (plan.state === 'finished') {
      return
    }

    if (plan.state === 'wait') {
      await wait(plan.seconds)

      continue
    }

    for (const { name } of plan.steps) {
      if (name !== RESEARCH_ADVANCE_STEP) {
        await executeBackgroundStep({
          db,
          run,
          step: name,
          localFetch: useNitroApp().localFetch as never,
          platform: readPlatformContext(event),
          runtime,
        })
      }
    }
  }
}

/**
 * Records that a reply goes on without its page and starts the Worker that
 * drives it. Returns the id of the run, or null when nothing may go on: the
 * user pressed Stop, the chat has another run or the user has too many.
 */
export async function startBackgroundRun(
  input: StartBackgroundRunInput,
): Promise<string | null> {
  const { appOrigin, db, logger, origin, userId } = input

  if (!await hasBackgroundRunCapacity(db, userId)) {
    logger.set({ attributes: { chatBackground: { skipped: 'capacity' } } })

    return null
  }

  const { token, hash } = await createResearchStepToken()
  const workflow = getResearchWorkflow()
  const instanceId = workflow ? ulid() : null
  const id = await insertBackgroundRun(db, {
    chatId: input.chatId,
    userId,
    sourceRunId: input.sourceRunId,
    messageId: input.messageId,
    origin,
    status: origin === 'disconnect' ? 'handover' : 'waiting',
    round: input.round,
    costLimitUsd: input.costLimitUsd,
    startCostUsd: input.startCostUsd,
    appOrigin,
    timeZone: input.timeZone ?? null,
    workflowInstanceId: instanceId,
    stepTokenHash: hash,
  })

  if (!id) {
    logger.set({ attributes: { chatBackground: { skipped: 'taken' } } })

    return null
  }

  if (!workflow || !instanceId) {
    runBackgroundLocally(input, id).catch((exception: unknown) => {
      logger.set({
        attributes: {
          chatBackground: { localRunError: exceptionMessage(exception) },
        },
      })
    })

    return id
  }

  try {
    await startResearchWorkflow(workflow, instanceId, {
      jobId: id,
      token,
      origin: appOrigin,
      task: 'chat',
    })
  } catch (exception) {
    logger.set({
      attributes: {
        chatBackground: { startError: exceptionMessage(exception) },
      },
    })
    await endBackgroundRun(db, id, {
      status: 'failed',
      reason: 'error',
      error: 'The background worker did not start',
    })

    return null
  }

  return id
}
