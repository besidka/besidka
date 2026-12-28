import type { UIMessage } from 'ai'
import type { MessageUsage } from '#shared/types/message-usage.d'
import type { ResearchMetadata } from '#shared/types/research.d'
import { isToolUIPart } from 'ai'
import { ARTIFACT_ATTACHMENT_PART_TYPE } from '#shared/utils/artifacts'
import {
  BUILTIN_COMMAND_PART_TYPE,
  isBuiltinCommandMessage,
} from '#shared/utils/builtin-commands'
import { DRIVE_FILE_PART_TYPE } from '#shared/utils/google-drive'
import { CONNECTOR_IMAGE_PART_TYPE } from '#shared/utils/connector-image-parts'
import { CONNECTORS_NOTICE_PART_TYPE } from '#shared/utils/connectors-parts'
import {
  TOOL_APPROVAL_DATA_PART_TYPE,
  TOOL_GRANT_DATA_PART_TYPE,
  isToolApprovalPart,
} from '#shared/utils/tool-approval-parts'
import { TOOL_BUDGET_PART_TYPE } from '#shared/utils/tool-rounds'
import { REPLY_STOPPED_PART_TYPE } from '#shared/utils/chat-reply-stopped'
import { GOOGLE_TOOLS_WITHHELD_PART_TYPE } from '#shared/utils/google-tools-withheld'
import { OMITTED_CONTEXT_FILES_PART_TYPE } from '#shared/utils/model-context-omissions'
import { KNOWLEDGE_NOTICE_PART_TYPE } from '#shared/utils/knowledge-notice'
import { joinSplitAnswerText } from '#shared/utils/split-answer-text'
import {
  SKILL_ACTIVATION_PART_TYPE,
  SKILL_INVOCATION_PART_TYPE,
} from '#shared/utils/skills/runtime'

const RESEARCH_PART_TYPE = 'data-research'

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
  return !isToolUIPart(part)
    && part.type !== ARTIFACT_ATTACHMENT_PART_TYPE
    && part.type !== SKILL_INVOCATION_PART_TYPE
    && part.type !== SKILL_ACTIVATION_PART_TYPE
    && part.type !== BUILTIN_COMMAND_PART_TYPE
    && part.type !== CONNECTORS_NOTICE_PART_TYPE
    && part.type !== CONNECTOR_IMAGE_PART_TYPE
    && part.type !== TOOL_APPROVAL_DATA_PART_TYPE
    && part.type !== TOOL_GRANT_DATA_PART_TYPE
    && part.type !== TOOL_BUDGET_PART_TYPE
    && part.type !== REPLY_STOPPED_PART_TYPE
    && part.type !== GOOGLE_TOOLS_WITHHELD_PART_TYPE
    && part.type !== OMITTED_CONTEXT_FILES_PART_TYPE
    && part.type !== KNOWLEDGE_NOTICE_PART_TYPE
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
    return part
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
 * The message parts a public share exposes: everything except tool parts,
 * artifact attachments (an artifact the owner attached from the library
 * is no part of what the chat shows, so sharing the chat never reveals it)
 * the skill invocation and activation parts (a skill is the owner's
 * private text, so its name never reaches a shared chat), the connector
 * notice (it names the owner's connectors), the `data-connector-image`
 * parts (a connector's images stay owner-only, and only `file` parts give a
 * share a file grant), the `data-tool-approval`
 * part of a call that waits for approval and the `data-tool-grant` part of
 * a call that ran under a remembered approval, and the
 * `data-reply-stopped` marker of a reply the owner stopped, and the
 * `data-google-tools-withheld` note (a hint for the owner only). Connector call
 * parts are `dynamic-tool` parts, which `isToolUIPart` covers. A message
 * that held only a pending approval has nothing left to show and is left
 * out. The messages of a built-in command (`/cost`, `/stats`, `/debug` and
 * the report Besidka wrote back) are left out whole: a report describes the
 * owner's account (spend, models, ids), which a share never shows.
 * A research report keeps its model, size and duration, never what the run
 * used or cost.
 * An answer that Claude cut around its citations is joined first, while the
 * tool parts that keep two texts apart are still there.
 * The shared view and the share personal-data check both read through this,
 * so the check sees exactly what a visitor would.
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
