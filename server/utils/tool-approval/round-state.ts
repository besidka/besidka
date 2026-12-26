import {
  getConnectorToolPartName,
  parseConnectorToolName,
} from '#shared/utils/connectors-parts'
import { isBesidkaChatToolName } from '#shared/utils/besidka-tool-permissions'
import { isGoogleToolName } from '#shared/utils/google-tool-approvals'
import {
  TOOL_APPROVAL_BESIDKA_READ_SOURCE,
  TOOL_APPROVAL_GOOGLE_READ_SOURCE,
} from '#shared/utils/tool-approval-policy'
import {
  chatHoldsGoogleData,
  chatHoldsGoogleToolContent,
} from '~~/server/utils/tool-approval/google'
import {
  classifyNativeTool,
  hasBesidkaToolResult,
} from '~~/server/utils/tool-approval/send'
import {
  createApprovalState,
  recordGoogleToolContent,
  recordTaint,
  recordToolRead,
} from '~~/server/utils/tool-approval/state'
import type { ApprovalState } from '~~/server/utils/tool-approval/state'
import { untrustedTaintOfToolResult } from '~~/server/utils/tool-approval/untrusted-results'

/**
 * Records a finished native lookup of the user's own data (a stored
 * document, kept images, other chats, memory, project knowledge) as the live
 * call did, because the new round gives the model its result again. Without
 * it a memory write or a web search in the new round would skip the approval
 * that the same call needs in the round that read the data.
 */
function recordNativePrivateRead(
  state: ApprovalState,
  part: unknown,
  toolName: string,
): void {
  const isFinished = (part as { state?: unknown }).state === 'output-available'
  const isOtherFamily = parseConnectorToolName(toolName) !== null
    || isBesidkaChatToolName(toolName)
    || isGoogleToolName(toolName)

  if (!isFinished || isOtherFamily) {
    return
  }

  if (!classifyNativeTool(toolName).readsPrivateData) {
    return
  }

  const taint = untrustedTaintOfToolResult(toolName)

  if (taint) {
    recordTaint(state, taint)
  }

  recordToolRead(state, TOOL_APPROVAL_BESIDKA_READ_SOURCE)
}

/**
 * The approval state a new round of a long tool task starts from: fresh
 * counters (each round has its own call budget) and the taint of the
 * connector, Besidka and Google results the reply already holds, which the
 * model reads again. A finished lookup of the user's own data also counts
 * again (`recordNativePrivateRead`). A Google result also counts as a tool
 * read of the turn, so web search stays withheld in the new round, and a
 * Google tool result with content keeps Run code withheld
 * (`chatHoldsGoogleToolContent`).
 */
export function createToolRoundApprovalState(parts: unknown): ApprovalState {
  const state = createApprovalState()

  if (!Array.isArray(parts)) {
    return state
  }

  for (const part of parts) {
    const toolName = getConnectorToolPartName(part)

    if (toolName && parseConnectorToolName(toolName)) {
      recordTaint(state, 'connector')
    }

    if (toolName) {
      recordNativePrivateRead(state, part, toolName)
    }

    if (hasBesidkaToolResult([part])) {
      recordTaint(state, 'besidka')
    }
  }

  if (chatHoldsGoogleData({ messages: [{ parts }] })) {
    recordTaint(state, 'google')
    recordToolRead(state, TOOL_APPROVAL_GOOGLE_READ_SOURCE)
  }

  if (chatHoldsGoogleToolContent([{ parts }])) {
    recordGoogleToolContent(state)
  }

  return state
}
