import type { LoggerLike } from '~~/server/utils/files/logger'
import { createError } from 'evlog'
import {
  claimBackgroundRunForPage,
  findActiveBackgroundRun,
} from '~~/server/utils/chats/background/runs'

type DbClient = ReturnType<typeof useDb>

interface ChatMessageRow {
  id: string
  publicId: string | null
  role: string
}

/**
 * Whether a request of the page may work on a chat whose reply goes on in the
 * background. The page can take the next step while the background part has
 * not started it. Otherwise it waits (`wait`), so one step never runs twice
 * and nobody pays for it twice.
 */
export async function resolvePageAccess(input: {
  db: DbClient
  chat: { id: string, messages: readonly ChatMessageRow[] }
  request:
    | { kind: 'send', messageId: string | undefined }
    | { kind: 'continuation' }
  logger: LoggerLike
}): Promise<'go' | 'wait'> {
  const { chat, db, logger, request } = input
  const run = await findActiveBackgroundRun(db, chat.id)

  if (!run) {
    return 'go'
  }

  if (request.kind === 'continuation') {
    const isClaimed = await claimBackgroundRunForPage(db, run)

    logger.set({ attributes: { chatBackground: { pageClaim: isClaimed } } })

    return isClaimed ? 'go' : 'wait'
  }

  const lastQuestion = chat.messages.findLast((message) => {
    return message.role === 'user'
  })

  if (
    lastQuestion
    && (lastQuestion.publicId ?? lastQuestion.id) === request.messageId
  ) {
    return 'wait'
  }

  throw createError({
    message: 'A task still works in this chat',
    status: 409,
    why: 'The last reply goes on in the background',
    fix: 'Wait until it ends, or stop it first',
  })
}
