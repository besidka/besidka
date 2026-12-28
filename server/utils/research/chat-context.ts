import type { UIMessage } from 'ai'
import { createError } from 'evlog'
import { joinSplitAnswerText } from '#shared/utils/split-answer-text'
import { resolveSendGoogleContent } from '~~/server/utils/google/data-guard'
import { getUserMessageText } from '~~/server/utils/research/job-claim'
import {
  chatHoldsGoogleData,
  chatMarkedOriginExtras,
} from '~~/server/utils/tool-approval/google'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

export interface ResearchChatMessage {
  role: string
  parts: UIMessage['parts']
}

interface ResearchChatInput {
  db: DbClient
  userId: number
  /** Missing on the page of a new chat, where nothing came before. */
  chatSlug: string | undefined
  topic: string
}

const MAX_MESSAGES = 8
const MAX_CHARACTERS = 6000
const MESSAGE_CHARACTERS = 1500

const ROLE_LABELS: Record<string, string> = {
  user: 'User',
  assistant: 'Assistant',
}

/**
 * The addresses of links would fill the limit after a report, and no text of
 * the chat may close the block that it stands in.
 */
function cleanMessageText(parts: UIMessage['parts']): string {
  return getUserMessageText(joinSplitAnswerText(parts))
    .replace(/\]\([^)\s]*\)/g, ']')
    .replace(/<\s*\/?\s*(?:chat|request)\b[^>]*>/gi, ' ')
    .trim()
}

/** A repeated start finds its own message at the end of the chat. */
function dropOwnMessage(
  messages: readonly ResearchChatMessage[],
  topic: string,
): readonly ResearchChatMessage[] {
  const last = messages.at(-1)
  const isOwn = last?.role === 'user'
    && getUserMessageText(last.parts).trim() === topic.trim()

  return isOwn ? messages.slice(0, -1) : messages
}

/**
 * The end of the chat before a research request, so that "how much do they
 * cost" has a subject. Text only and with a fixed limit, because the user pays
 * for it. Empty when nothing came before.
 */
export function buildResearchChatContext(
  messages: readonly ResearchChatMessage[],
  topic: string,
): string {
  const lines: string[] = []
  let charactersLeft = MAX_CHARACTERS

  for (const { parts, role } of dropOwnMessage(messages, topic).toReversed()) {
    const label = ROLE_LABELS[role]
    const text = label ? cleanMessageText(parts) : ''

    if (!text) {
      continue
    }

    const limit = Math.min(MESSAGE_CHARACTERS, charactersLeft)

    lines.unshift(`${label}: ${text.slice(0, limit)}`)
    charactersLeft -= Math.min(text.length, limit)

    if (charactersLeft <= 0 || lines.length === MAX_MESSAGES) {
      break
    }
  }

  return lines.join('\n\n').toWellFormed()
}

function createChatNotFoundError() {
  return createError({ message: 'Chat not found.', status: 404 })
}

/** For the estimate, which sends nothing to a model. */
export async function loadResearchChatContext(
  input: ResearchChatInput,
): Promise<string> {
  const { chatSlug, db, topic, userId } = input

  if (!chatSlug) {
    return ''
  }

  const chat = await db.query.chats.findFirst({
    where: { slug: chatSlug, userId, RAW: isInReachableSpace },
    columns: { id: true },
    with: {
      messages: {
        columns: { role: true, parts: true },
        orderBy: { id: 'desc' },
        limit: MAX_MESSAGES + 1,
      },
    },
  })

  if (!chat) {
    throw createChatNotFoundError()
  }

  return buildResearchChatContext(chat.messages.toReversed(), topic)
}

/**
 * For a request to a model. A chat with Google data gives nothing: what the
 * model takes from it could end up in a search query.
 */
export async function loadSendableResearchChatContext(
  input: ResearchChatInput,
): Promise<string> {
  const { chatSlug, db, topic, userId } = input

  if (!chatSlug) {
    return ''
  }

  const chat = await db.query.chats.findFirst({
    where: { slug: chatSlug, userId, RAW: isInReachableSpace },
    columns: { id: true, googleDataAt: true },
    extras: chatMarkedOriginExtras(),
    with: {
      messages: {
        columns: { role: true, parts: true },
        orderBy: { id: 'asc' },
      },
    },
  })

  if (!chat) {
    throw createChatNotFoundError()
  }

  const { holdsGoogleContent } = await resolveSendGoogleContent({
    db,
    userId,
    chatMessages: chat.messages,
    newMessageParts: [],
  })

  return holdsGoogleContent || chatHoldsGoogleData(chat)
    ? ''
    : buildResearchChatContext(chat.messages, topic)
}
