import type { UIMessage } from 'ai'
import type { VoiceCallReply } from '~/types/voice-call'
import { joinSplitAnswerText } from '#shared/utils/split-answer-text'

/**
 * The reply to the last question of a chat, as the voice needs it. Without
 * any message after the question the reply has not started: the page of a
 * new chat is open for a moment before it sends its first question. That
 * must not look like an answer without a text.
 */
export function describeVoiceReply(input: {
  messages: UIMessage[]
  isActive: boolean
  hasPendingApproval: boolean
  isErrorPart: (
    message: UIMessage,
    part: UIMessage['parts'][number],
  ) => boolean
}): VoiceCallReply {
  const questionIndex = input.messages.findLastIndex((message) => {
    return message.role === 'user'
  })
  const replyMessages = input.messages.slice(questionIndex + 1)
  const hasError = replyMessages.some((message) => {
    return message.parts.some(part => input.isErrorPart(message, part))
  })
  const text = hasError
    ? ''
    : replyMessages
      .flatMap(message => joinSplitAnswerText(message.parts))
      .flatMap(part => part.type === 'text' ? [part.text] : [])
      .join('\n\n')

  if (input.isActive || replyMessages.length === 0) {
    return { phase: 'running', text }
  }

  if (input.hasPendingApproval) {
    return { phase: 'approval', text }
  }

  return { phase: hasError ? 'failed' : 'done', text }
}
