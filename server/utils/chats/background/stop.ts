import type { LoggerLike } from '~~/server/utils/files/logger'
import { stopBackgroundRuns } from '~~/server/utils/chats/background/runs'
import { generationInProgressKvKey } from '~~/server/utils/chats/generation-in-progress'
import { stopGenerationLease } from '~~/server/utils/chats/generation-lease'
import { terminateResearchWorkflow } from '~~/server/utils/research/custom/workflow'

/**
 * Ends the background part of a chat: no new round starts, and the round or
 * the handed over request that still runs gets the stop marker of its own
 * run, so it ends within seconds and stores what it did.
 */
export async function stopChatInBackground(input: {
  db: ReturnType<typeof useDb>
  kv: Parameters<typeof stopGenerationLease>[0]
  chatId: string
  userId: number
  /** Set while the feature is on, so this run cannot be handed over later. */
  pageRunId?: string
  logger: LoggerLike
}): Promise<{ hadRun: boolean, runIds: string[] }> {
  const { chatId, db, kv, logger, pageRunId, userId } = input
  const runs = await stopBackgroundRuns(db, { chatId, userId, pageRunId })
  const runIds: string[] = []

  for (const run of runs) {
    const { runIds: stoppedRunIds } = await stopGenerationLease(
      kv,
      generationInProgressKvKey(chatId, run.messageId ?? ''),
      run.currentRunId ?? run.sourceRunId,
    )

    runIds.push(...stoppedRunIds)
    await terminateResearchWorkflow(run.workflowInstanceId, logger)
  }

  return { hadRun: runs.length > 0, runIds }
}
