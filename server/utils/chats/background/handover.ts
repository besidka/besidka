import type { LoggerLike } from '~~/server/utils/files/logger'
import type { ChatBackgroundRound } from '~~/server/utils/chats/background/context'
import type { StartBackgroundRunInput } from '~~/server/utils/chats/background/start'
import { GENERATION_HANDOVER_REASON } from '~~/server/utils/chats/generation-lease'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import {
  isBackgroundRunStillActive,
  updateBackgroundRun,
} from '~~/server/utils/chats/background/runs'
import { startBackgroundRun } from '~~/server/utils/chats/background/start'

type DbClient = ReturnType<typeof useDb>

/**
 * How long a request goes on after its page left. Workers give it about 30
 * seconds, and the reply must be stored inside them.
 */
export const HANDOVER_DEADLINE_MS = 18_000

/** How often a background round looks for a Stop. */
export const BACKGROUND_STOP_CHECK_MS = 5_000

export interface ChatHandoverOptions {
  db: DbClient
  /** Set when the background Worker runs this request. */
  background: ChatBackgroundRound | null
  start: Omit<StartBackgroundRunInput, 'origin' | 'startCostUsd'>
  /** Ends the model call. */
  abort: (reason: string) => void
  logger: LoggerLike
}

export interface ChatHandover {
  /** On a page that left. False when the reply must end instead. */
  request: () => Promise<boolean>
  /** Ends the step that runs now, for a deadline or a Stop. */
  cut: () => void
  /** Whether the tool loop must stop after the step that just ended. */
  shouldPause: () => boolean
  markPaused: () => void
  /** Whether the loop stopped between steps while the model had more to do. */
  isPaused: () => boolean
  /** Whether a step was cut in the middle. */
  isCut: () => boolean
  /** Whether another part tells the user about the end of this reply. */
  isFollowed: () => boolean
  /** Whether Stop ended the run after the page handed it over. */
  isStopped: () => Promise<boolean>
  /** After everything of this round is stored and its lease is free. */
  settle: (input: {
    continues: boolean
    costUsd: number | null
  }) => Promise<void>
}

/**
 * Lets a reply go on without its page (BES-418). When the page leaves, the
 * step that runs now gets a short time to end, the reply is stored with a
 * mark that says where to go on, and the background Worker runs the next
 * rounds. A round that the Worker runs uses the same object: it pauses on its
 * cost limit or a Stop, and starts no second run.
 */
export function createChatHandover(options: ChatHandoverOptions): ChatHandover {
  const { abort, background, db, logger, start } = options
  let id: string | null = null
  let isRequested = false
  let hasPaused = false
  let hasCut = false
  let isSettled = false
  let deadline: ReturnType<typeof setTimeout> | undefined
  let stopWatch: ReturnType<typeof setInterval> | undefined

  function cut(): void {
    if (hasCut) {
      return
    }

    hasCut = true
    abort(GENERATION_HANDOVER_REASON)
  }

  function requestPause(): void {
    isRequested = true
    deadline ??= setTimeout(cut, HANDOVER_DEADLINE_MS)
  }

  async function checkForStop(runId: string): Promise<void> {
    try {
      if (!await isBackgroundRunStillActive(db, runId)) {
        clearInterval(stopWatch)
        cut()
      }
    } catch (exception) {
      logger.set({
        attributes: {
          chatBackground: { stopCheckError: exceptionMessage(exception) },
        },
      })
    }
  }

  if (background) {
    stopWatch = setInterval(() => {
      checkForStop(background.id)
    }, BACKGROUND_STOP_CHECK_MS)
  }

  async function request(): Promise<boolean> {
    if (isSettled) {
      return false
    }

    if (background) {
      requestPause()

      return true
    }

    requestPause()

    try {
      id = await startBackgroundRun({
        ...start,
        origin: 'disconnect',
        startCostUsd: null,
      })
    } catch (exception) {
      logger.set({
        attributes: {
          chatBackground: { handoverError: exceptionMessage(exception) },
        },
      })
    }

    if (id) {
      return true
    }

    isRequested = false
    clearTimeout(deadline)

    return false
  }

  async function settle(input: {
    continues: boolean
    costUsd: number | null
  }): Promise<void> {
    isSettled = true
    clearTimeout(deadline)
    clearInterval(stopWatch)

    if (background) {
      return
    }

    try {
      if (id) {
        await updateBackgroundRun(db, id, ['handover'], {
          status: 'waiting',
          readyAt: new Date(),
          startCostUsd: input.costUsd,
        })

        return
      }

      if (input.continues && !isRequested) {
        await startBackgroundRun({
          ...start,
          origin: 'round-end',
          startCostUsd: input.costUsd,
        })
      }
    } catch (exception) {
      logger.set({
        attributes: {
          chatBackground: { settleError: exceptionMessage(exception) },
        },
      })
    }
  }

  return {
    request,
    cut,
    shouldPause: () => isRequested,
    markPaused: () => {
      hasPaused = true
    },
    isPaused: () => hasPaused,
    isCut: () => hasCut,
    isFollowed: () => background !== null || id !== null,
    isStopped: async () => {
      return id !== null && !await isBackgroundRunStillActive(db, id)
    },
    settle,
  }
}
