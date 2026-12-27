import type { BackgroundRunRow } from '~~/server/utils/chats/background/runs'
import type { ResearchRuntime } from '~~/server/utils/research/runtime'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { TOOL_ROUNDS_PER_MESSAGE } from '#shared/utils/tool-rounds'
import {
  decideBackgroundRun,
  finishBackgroundRun,
} from '~~/server/utils/chats/background/advance'
import type { ChatBackgroundRound } from '~~/server/utils/chats/background/context'
import { runChatRound } from '~~/server/utils/chats/background/round'
import {
  isBackgroundRunStillActive,
  updateBackgroundRun,
} from '~~/server/utils/chats/background/runs'
import { createGenerationRunId } from '~~/server/utils/chats/generation-lease'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

const ROUND_STEP = /^round-(\d{1,2})$/

export interface BackgroundStepInput {
  db: DbClient
  run: BackgroundRunRow
  step: string
  localFetch: Parameters<typeof runChatRound>[0]['localFetch']
  platform: Record<string, unknown>
  runtime: ResearchRuntime
  signal?: AbortSignal
  logger?: LoggerLike
}

export type BackgroundStepState = 'done' | 'failed' | 'skipped'

/**
 * Runs the round that a step names, once. The stored reply decides again
 * whether this round is the next one, and the update to `running` is the
 * claim, so a repeated call, a page that came back or a Stop leaves nothing
 * to run.
 */
export async function executeBackgroundStep(
  input: BackgroundStepInput,
): Promise<BackgroundStepState> {
  const { db, logger, run, runtime } = input
  const round = Number(ROUND_STEP.exec(input.step)?.[1] ?? 0)
  const decision = await decideBackgroundRun(db, run)

  if (
    !round
    || decision.kind !== 'run'
    || decision.round !== round
    || run.roundsRun >= TOOL_ROUNDS_PER_MESSAGE
  ) {
    return 'skipped'
  }

  const chat = await db.query.chats.findFirst({
    where: { id: run.chatId, userId: run.userId, RAW: isInReachableSpace },
    columns: { slug: true },
  })

  if (!chat) {
    return 'skipped'
  }

  const runId = createGenerationRunId()
  const isClaimed = await updateBackgroundRun(
    db,
    run.id,
    [run.status],
    {
      status: 'running',
      round,
      roundsRun: run.roundsRun + 1,
      currentRunId: runId,
    },
    run.roundsRun,
  )

  if (!isClaimed) {
    return 'skipped'
  }

  const background: ChatBackgroundRound = {
    id: run.id,
    endedRunIds: [run.sourceRunId, run.currentRunId]
      .filter(id => id !== null),
    costLimitUsd: run.costLimitUsd,
    spentUsd: decision.spentUsd,
  }
  let error: string | null

  try {
    const result = await runChatRound({
      localFetch: input.localFetch,
      platform: input.platform,
      waitUntil: runtime.waitUntil,
      run,
      slug: chat.slug,
      round,
      runId,
      background,
      signal: input.signal,
    })

    error = result.error
  } catch (exception) {
    error = exceptionMessage(exception)
  }

  if (error === null) {
    await updateBackgroundRun(db, run.id, ['running'], {
      status: 'waiting',
      readyAt: new Date(),
    })

    return 'done'
  }

  logger?.set({ attributes: { chatBackground: { roundError: error } } })

  if (await isBackgroundRunStillActive(db, run.id)) {
    await finishBackgroundRun({
      db,
      run,
      end: { status: 'failed', reason: 'error', error },
      runtime,
    })
  }

  return 'failed'
}
