import type { UIMessage } from 'ai'
import { isToolUIPart } from 'ai'
import { mergeCutAnswerText } from '#shared/utils/split-answer-text'
import { TOOL_BUDGET_PART_TYPE } from '#shared/utils/tool-rounds'
import type { ToolBudgetPartData } from '#shared/utils/tool-rounds'
import { hasMeaningfulAssistantParts } from '~~/server/utils/chats/persist-user-message'

type Part = UIMessage['parts'][number]

export const INTERRUPTED_TOOL_CALL_ERROR = 'This call was interrupted, so '
  + 'its result is not known. It may have run. Check before you repeat it.'

const RUNNING_TOOL_STATES = new Set(['input-available', 'approval-responded'])

function settleToolPart(part: Part): Part | null {
  if (!isToolUIPart(part)) {
    return part
  }

  if (part.state === 'input-streaming') {
    return null
  }

  if (!RUNNING_TOOL_STATES.has(part.state)) {
    return part
  }

  if (part.providerExecuted) {
    return null
  }

  if (
    part.state === 'approval-responded'
    && part.approval.approved === false
  ) {
    return { ...part, state: 'output-denied' } as unknown as Part
  }

  return {
    ...part,
    state: 'output-error',
    errorText: INTERRUPTED_TOOL_CALL_ERROR,
  } as unknown as Part
}

/**
 * The parts of a reply that was cut in the middle of a step, so that the
 * next round can go on from them. The cut step is dropped when it had no
 * tool call: the next round thinks again instead of going on from half a
 * sentence. A step with a tool call stays, and a call that was still running
 * becomes an error that says so, because it may have changed something. A
 * search inside the provider changes nothing and is dropped. The
 * first `storedPartCount` parts belong to earlier rounds: only their calls
 * that this round ran are settled.
 */
export function settleInterruptedParts(
  parts: UIMessage['parts'],
  storedPartCount: number,
): UIMessage['parts'] {
  const stored = parts.slice(0, storedPartCount)
  const added = parts.slice(storedPartCount)
  const lastStepStart = added.findLastIndex((part) => {
    return part.type === 'step-start'
  })
  const stepStart = Math.max(lastStepStart, 0)
  const openStep = mergeCutAnswerText(added.slice(stepStart))
  const cutStep = openStep.flatMap(part => settleToolPart(part) ?? [])
  const hasToolCall = cutStep.some(part => isToolUIPart(part))
  const keptStep = hasToolCall
    ? cutStep.map((part) => {
      return (part.type === 'text' || part.type === 'reasoning')
        && part.state === 'streaming'
        ? { ...part, state: 'done' as const }
        : part
    })
    : cutStep.filter((part) => {
      return part.type !== 'step-start'
        && part.type !== 'text'
        && part.type !== 'reasoning'
    })

  return [
    ...stored.flatMap(part => settleToolPart(part) ?? []),
    ...added.slice(0, stepStart),
    ...keptStep,
  ]
}

/** The same part that the stream writes when a round ends on its budget. */
export function createToolBudgetPart(data: ToolBudgetPartData): Part {
  return {
    type: TOOL_BUDGET_PART_TYPE,
    id: `tool-budget-${data.round}`,
    data,
  } as unknown as Part
}

/**
 * A reply that was handed over before its first step ended: it holds only
 * the mark that says where to go on, so a retry of its question replaces it.
 */
export function isEmptyPausedReply(parts: unknown): boolean {
  return Array.isArray(parts)
    && parts.at(-1)?.type === TOOL_BUDGET_PART_TYPE
    && !hasMeaningfulAssistantParts(parts as UIMessage['parts'])
}
