import type { TextUIPart, UIMessage } from 'ai'
import { isOutputCardPart } from '~/utils/artifact-parts'
import { isPersistedFailureTextPart } from '~/utils/chat-failure-notice'
import { isGeneratedImagePart } from '~/utils/generated-images'

/**
 * True when `part` renders as a block card in the message body: a generated
 * image, an artifact or a document. Text, reasoning and the parts that render
 * nothing (a Run code call is a reasoning step) are not cards.
 */
export function isCardMessagePart(
  message: UIMessage,
  part: unknown,
): boolean {
  return isGeneratedImagePart(message, part)
    || isOutputCardPart(part)
}

function isTextMessagePart(
  part: UIMessage['parts'][number],
): part is TextUIPart {
  return part.type === 'text'
}

function isErrorTextPart(
  message: UIMessage,
  part: UIMessage['parts'][number],
): boolean {
  return isTextMessagePart(part)
    && ((part as { error?: unknown }).error !== undefined
      || isPersistedFailureTextPart(message, part))
}

/**
 * For every part: does this text go on from another text, with nothing shown
 * between them? A provider can split one answer into many text parts, so such
 * a text keeps the space of a line. Everything else gets the space between two
 * blocks, which the bubble sets (`docs/ui/bubble-spacing.md`). Parts that show
 * nothing here (`step-start`, reasoning, source links, tool calls) are skipped,
 * and an error text is a card.
 */
export function getTextContinuations(
  message: UIMessage,
  parts: UIMessage['parts'],
): boolean[] {
  let isPreviousText = false

  return parts.map((part) => {
    if (isCardMessagePart(message, part) || isErrorTextPart(message, part)) {
      isPreviousText = false

      return false
    }

    if (!isTextMessagePart(part) || part.text.trim().length === 0) {
      return false
    }

    const isContinuation = isPreviousText

    isPreviousText = true

    return isContinuation
  })
}
