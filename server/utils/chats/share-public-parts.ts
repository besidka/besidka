import type { UIMessage } from 'ai'
import type { MessageUsage } from '#shared/types/message-usage.d'
import type { ResearchMetadata } from '#shared/types/research.d'
import { ARTIFACT_DATA_PART_TYPE } from '#shared/utils/artifacts'
import { isBuiltinCommandMessage } from '#shared/utils/builtin-commands'
import { DOCUMENT_DATA_PART_TYPE } from '#shared/utils/documents'
import { DRIVE_FILE_PART_TYPE } from '#shared/utils/google-drive'
import { joinSplitAnswerText } from '#shared/utils/split-answer-text'
import { isToolApprovalPart } from '#shared/utils/tool-approval-parts'

const RESEARCH_PART_TYPE = 'data-research'

/**
 * The only parts a visitor of a shared chat gets. A new part type stays
 * private until it is added here, because most of them tell something about
 * the owner's account, tools or model (BES-854).
 */
const PUBLIC_PART_TYPES: ReadonlySet<string> = new Set([
  'text',
  'reasoning',
  'step-start',
  'file',
  'source-url',
  'source-document',
  ARTIFACT_DATA_PART_TYPE,
  DOCUMENT_DATA_PART_TYPE,
  DRIVE_FILE_PART_TYPE,
  RESEARCH_PART_TYPE,
  'data-research-trace',
])

/**
 * A user message that only attached a skill or ran a built-in command has no
 * part left once those parts are filtered out. The shared view and a
 * visitor's branch skip it instead of showing or copying an empty bubble.
 */
export function dropEmptyUserMessages<
  TMessage extends { role: string, parts: UIMessage['parts'] },
>(messages: TMessage[]): TMessage[] {
  return messages.filter((message) => {
    return message.role !== 'user' || message.parts.length > 0
  })
}

function isPublicPart(part: UIMessage['parts'][number]): boolean {
  return PUBLIC_PART_TYPES.has(part.type)
}

/**
 * The notes of a provider on a part (ids, signatures, encrypted reasoning,
 * cited passages) and the provider's own id of a reasoning part name the
 * provider and help only the owner's next request to it.
 */
function withoutProviderDetails(
  part: UIMessage['parts'][number],
): UIMessage['parts'][number] {
  const {
    providerMetadata: _providerMetadata,
    id: _providerId,
    ...publicPart
  } = part as UIMessage['parts'][number] & {
    providerMetadata?: unknown
    id?: string
  }

  return publicPart as UIMessage['parts'][number]
}

/** A shared report shows no tokens, searches or spend of its run. */
function toPublicResearchPart(
  part: UIMessage['parts'][number],
): UIMessage['parts'][number] {
  const { data } = part as unknown as { data: ResearchMetadata }
  const publicData: ResearchMetadata = {
    provider: data.provider,
    level: data.level,
    modelId: data.modelId,
    ...(data.durationMs === undefined
      ? {}
      : { durationMs: data.durationMs }),
  }

  return {
    type: RESEARCH_PART_TYPE,
    data: publicData,
  } as unknown as UIMessage['parts'][number]
}

/**
 * The Privacy Policy promises that visitors never see what a research run
 * cost, also when the owner shares message details. So a report gives up its
 * usage (tokens, searches, cost) before a public answer is built from it.
 */
export function withoutResearchUsage<
  TMessage extends { parts: unknown, usage?: MessageUsage | null },
>(message: TMessage): TMessage {
  const isReport = Array.isArray(message.parts)
    && message.parts.some(part => part?.type === RESEARCH_PART_TYPE)

  return isReport ? { ...message, usage: null } : message
}

/**
 * A Google Drive reference in a public share carries only the file name:
 * no Drive id, no link and no media type, so a visitor learns nothing that
 * opens or identifies the file at Google. The copy itself is never granted
 * to a share (`docs/google.md`, section 5.3).
 */
function toPublicPart(
  part: UIMessage['parts'][number],
): UIMessage['parts'][number] {
  if (part.type === RESEARCH_PART_TYPE) {
    return toPublicResearchPart(part)
  }

  if (part.type !== DRIVE_FILE_PART_TYPE) {
    return withoutProviderDetails(part)
  }

  const name = (part as { data?: { name?: unknown } }).data?.name

  return {
    type: DRIVE_FILE_PART_TYPE,
    data: {
      driveFileId: '',
      name: typeof name === 'string' ? name : '',
      mimeType: '',
      link: '',
    },
  } as unknown as UIMessage['parts'][number]
}

/**
 * The message parts a public share exposes: only the types of
 * `PUBLIC_PART_TYPES`, without the provider's notes on them. So tool and
 * connector calls, approvals, skills, connector images, artifacts attached
 * from the library, notes for the owner and the `custom` parts of a provider
 * (model, tokens) stay private, whatever the share switches say. The switch
 * for message details adds the model and the usage next to the parts.
 * A message that held only a pending approval has nothing left to show and is
 * left out. The messages of a built-in command (`/cost`, `/stats`, `/debug`
 * and the report Besidka wrote back) are left out whole: a report describes
 * the owner's account (spend, models, ids), which a share never shows.
 * A research report keeps its model, size and duration, never what the run
 * used or cost.
 * An answer that Claude cut around its citations is joined first, while the
 * tool parts that keep two texts apart are still there.
 * The shared view, its context panel, a visitor's branch and the share
 * personal-data check all read through this, so the check sees exactly what a
 * visitor would. See `docs/chats/shared-chat-parts.md`.
 */
export function filterPublicParts<
  TMessage extends { parts: UIMessage['parts'] },
>(messages: TMessage[]): TMessage[] {
  return messages
    .filter(message => !isBuiltinCommandMessage(message))
    .map((message) => {
      return {
        message: {
          ...message,
          parts: joinSplitAnswerText(message.parts)
            .filter(isPublicPart)
            .map(toPublicPart),
        },
        hadApprovalPart: message.parts.some(isToolApprovalPart),
      }
    })
    .filter(({ message, hadApprovalPart }) => {
      return !hadApprovalPart
        || message.parts.some(part => part.type !== 'step-start')
    })
    .map(({ message }) => message)
}
