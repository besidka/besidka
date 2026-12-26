import type { UIMessage } from 'ai'
import type {
  KnowledgeNotice,
  KnowledgeNoticeData,
} from '#shared/types/model-context.d'

type MessagePart = UIMessage['parts'][number]

export const KNOWLEDGE_NOTICE_PART_TYPE = 'data-knowledge-notice'

const KNOWLEDGE_NOTICES: KnowledgeNotice[] = [
  'full-does-not-fit',
  'included-does-not-fit',
  'media-omitted',
  'unavailable',
]

function isKnowledgeNoticePart(
  part: MessagePart,
): part is MessagePart & { data: KnowledgeNoticeData } {
  if (part.type !== KNOWLEDGE_NOTICE_PART_TYPE) {
    return false
  }

  const { data } = part as { data?: Partial<KnowledgeNoticeData> }

  return data?.notice !== undefined
    && KNOWLEDGE_NOTICES.includes(data.notice)
}

/** What a send left out of the project files, in one line for the chat. */
export function getKnowledgeNoticeText(
  message: Pick<UIMessage, 'parts'>,
): string | null {
  const part = message.parts?.find(isKnowledgeNoticePart)

  if (!part) {
    return null
  }

  const modelName = part.data.modelName || 'The model'

  switch (part.data.notice) {
    case 'full-does-not-fit':
      return `The project files don't fit this message. ${modelName} could `
        + 'only search them.'
    case 'included-does-not-fit':
      return 'Some project files you always include didn\'t fit this message. '
        + `${modelName} could only search them.`
    case 'media-omitted':
      return `${modelName} didn't get some images or scans of this project. `
        + 'Project settings show which ones.'
    case 'unavailable':
      return `${modelName} didn't get some project files because they `
        + 'couldn\'t be loaded. Try again in a minute.'
  }
}
