import type { Tools } from '#shared/types/chats.d'
import {
  CODE_EXECUTION_CODE_MAX_BYTES,
  CODE_EXECUTION_STREAM_MAX_BYTES,
  isDataCodeExecutionFilesPart,
  isDataCodeExecutionSavingPart,
} from '#shared/utils/code-execution'
import type {
  CodeExecutionLanguage,
  CodeExecutionSkippedFile,
  CodeExecutionView,
} from '#shared/utils/code-execution'

export { getCodeExecutionNote } from '#shared/utils/code-execution-notes'

export const CODE_EXECUTION_TOOL_LABEL = 'Run code'
export const CODE_EXECUTION_TOOL_ICON = 'lucide:square-terminal'

const CONFIRMATION_KEY_PREFIX = 'besidka:code-execution-confirmed:'

const BYTES_PER_KILOBYTE = 1024
const LANGUAGE_LABELS: Record<CodeExecutionLanguage, string> = {
  python: 'Python',
  bash: 'Bash',
  text: 'Text',
}

export const CODE_EXECUTION_CODE_TRUNCATED_NOTICE = `Code was truncated to ${
  CODE_EXECUTION_CODE_MAX_BYTES / BYTES_PER_KILOBYTE
} KB.`
export const CODE_EXECUTION_STREAM_TRUNCATED_NOTICE
  = `Output was truncated to ${
    CODE_EXECUTION_STREAM_MAX_BYTES / BYTES_PER_KILOBYTE
  } KB.`

export function getCodeExecutionLanguageLabel(
  language: CodeExecutionLanguage,
): string {
  return LANGUAGE_LABELS[language]
}

export function stripCodeExecutionTool(tools: Tools): Tools {
  return tools.filter((tool) => {
    return tool !== 'code_execution'
  })
}

export function getCodeExecutionSkippedFiles(
  parts: readonly unknown[],
): CodeExecutionSkippedFile[] {
  return parts.flatMap((part) => {
    return isDataCodeExecutionFilesPart(part) ? part.data.skipped : []
  })
}

/**
 * How many Run code files the reply is still saving (BES-567): the sum of
 * the streamed "saving" markers, each set back to 0 once its step's files
 * are saved.
 */
export function getCodeExecutionSavingCount(
  parts: readonly unknown[],
): number {
  return parts.reduce<number>((total, part) => {
    return isDataCodeExecutionSavingPart(part)
      ? total + Math.max(0, part.data.count)
      : total
  }, 0)
}

function hasFailingReturnCode(view: CodeExecutionView): boolean {
  return view.returnCode !== null && view.returnCode !== 0
}

/**
 * A run failed when the provider reported an error, it was denied, or the
 * code exited with a non-zero code. A run that is still waiting for a result
 * is not a failure.
 */
export function isCodeExecutionStepFailed(
  view: CodeExecutionView,
  isPending: boolean,
): boolean {
  if (isPending) {
    return false
  }

  return view.state === 'error' || hasFailingReturnCode(view)
}

/**
 * The short reason under a failed Run code step: the provider's error or a
 * non-zero exit code. A run with no result in a reply that has finished and
 * is stored gets the neutral "did not report a result"; while a reply is
 * streaming, resuming or recovering the missing result says nothing. Empty
 * for a pending or successful run.
 */
export function getCodeExecutionStepReason(
  view: CodeExecutionView,
  isPending: boolean,
  isReplyFinished: boolean = false,
): string {
  if (isPending) {
    return ''
  }

  if (view.errorText) {
    return view.errorText
  }

  if (hasFailingReturnCode(view)) {
    return `Exited with code ${view.returnCode}`
  }

  return view.state === 'running' && isReplyFinished
    ? 'The run did not report a result'
    : ''
}

/**
 * The reason as one sentence: a reason that already ends in punctuation does
 * not get a second period.
 */
export function formatCodeExecutionStepReason(reason: string): string {
  return /[.!?…]$/.test(reason) ? reason : `${reason}.`
}

function getConfirmationKey(providerId: string): string {
  return `${CONFIRMATION_KEY_PREFIX}${providerId}`
}

export function readCodeExecutionConfirmed(providerId: string): boolean {
  try {
    return globalThis.localStorage?.getItem(
      getConfirmationKey(providerId),
    ) === 'true'
  } catch {
    return false
  }
}

export function writeCodeExecutionConfirmed(providerId: string): void {
  try {
    globalThis.localStorage?.setItem(getConfirmationKey(providerId), 'true')
  } catch {
    return
  }
}
