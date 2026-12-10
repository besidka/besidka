import type { ToolSet } from 'ai'
import { tool, zodSchema } from 'ai'
import { z } from 'zod'
import {
  SAVE_RUN_CODE_FILES_TOOL_NAME,
  getCodeExecutionSkipReasonText,
} from '#shared/utils/code-execution'
import type { CodeExecutionSkippedFile } from '#shared/utils/code-execution'
import { withFollowUpTurn } from '~~/server/utils/ai/tool-loop'

export const SAVE_RUN_CODE_FILES_TIMEOUT_MS = 90_000

export interface RunCodeSavedFile {
  fileId: string
  filename: string
  mediaType: string
}

export interface RunCodeSaveResult {
  saved: RunCodeSavedFile[]
  skipped: CodeExecutionSkippedFile[]
}

/**
 * Connects the `save_run_code_files` tool, which runs inside the model's
 * tool loop, with the Run code stream transform, which sees the files a run
 * made and stores them. The SDK runs a tool only once its model call ended,
 * and by then the call's chunks are on their way to the transform, so the
 * transform stores the files when it reaches the call and hands the result
 * to the waiting tool here. Either side may arrive first.
 */
export interface RunCodeSaveBridge {
  waitForSave: (
    toolCallId: string,
    timeoutMs?: number,
  ) => Promise<RunCodeSaveResult | null>
  resolveSave: (toolCallId: string, result: RunCodeSaveResult | null) => void
  settleAll: () => void
}

export function createRunCodeSaveBridge(): RunCodeSaveBridge {
  const results = new Map<string, RunCodeSaveResult | null>()
  const waiters = new Map<string, (result: RunCodeSaveResult | null) => void>()
  let isSettled = false

  return {
    waitForSave(toolCallId, timeoutMs = SAVE_RUN_CODE_FILES_TIMEOUT_MS) {
      if (results.has(toolCallId)) {
        const result = results.get(toolCallId) ?? null

        results.delete(toolCallId)

        return Promise.resolve(result)
      }

      if (isSettled) {
        return Promise.resolve(null)
      }

      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          waiters.delete(toolCallId)
          resolve(null)
        }, timeoutMs)

        waiters.set(toolCallId, (result) => {
          clearTimeout(timer)
          waiters.delete(toolCallId)
          resolve(result)
        })
      })
    },
    resolveSave(toolCallId, result) {
      const waiter = waiters.get(toolCallId)

      if (waiter) {
        waiter(result)

        return
      }

      results.set(toolCallId, result)
    },
    settleAll() {
      isSettled = true

      for (const waiter of [...waiters.values()]) {
        waiter(null)
      }
    },
  }
}

export const SAVE_RUN_CODE_FILES_DESCRIPTION = [
  'Save the files your code put in $OUTPUT_DIR so far to the user\'s',
  'library now, and get their file_ids. Call it after the code made the',
  'final files and before you use them in the same reply: put images in',
  'a document with create_document (with revisionOf to edit a document of',
  'this chat), look at them with view_images when it is offered, or link',
  'them. Files not',
  'saved here are still saved when the reply ends, but their file_ids',
  'are known only in the next message.',
].join(' ')

export const SAVE_RUN_CODE_FILES_PENDING_TEXT = 'The files could not be '
  + 'saved yet. They are saved when the reply ends. Do not use or promise '
  + 'file_ids in this reply; tell the user the files are being saved.'

export const SAVE_RUN_CODE_FILES_NOTE = 'Only these saved files are in the '
  + 'user\'s library. Use their file_ids; never link sandbox paths. Files '
  + 'that were not saved do not exist for the user: do not say they do.'

export interface SaveRunCodeFilesOutput {
  status: 'saved' | 'pending'
  saved?: Array<{ fileId: string, name: string }>
  notSaved?: Array<{ name: string, reason: string }>
  message: string
}

export function describeRunCodeSaveResult(
  result: RunCodeSaveResult | null,
): SaveRunCodeFilesOutput {
  if (!result) {
    return { status: 'pending', message: SAVE_RUN_CODE_FILES_PENDING_TEXT }
  }

  return {
    status: 'saved',
    saved: result.saved.map((file) => {
      return { fileId: file.fileId, name: file.filename }
    }),
    notSaved: result.skipped.map((file) => {
      return {
        name: file.filename,
        reason: getCodeExecutionSkipReasonText(file.reason)
          .replace(/^file not saved: /, ''),
      }
    }),
    message: result.saved.length > 0 || result.skipped.length > 0
      ? SAVE_RUN_CODE_FILES_NOTE
      : 'No new files were found in $OUTPUT_DIR since the last save.',
  }
}

/**
 * The `save_run_code_files` chat tool (BES-560): offered only on a direct
 * Anthropic send with Run code and its file saving on, where the files a
 * run made are known from the run's result. It stores what the runs of the
 * reply made so far, with the caps and order of the end-of-step save, and
 * returns the new file ids, so the model can place images in a document or
 * look at them in the same reply. When the transform does not answer in
 * time the files are saved when the reply ends, as before, and the model is
 * told not to use ids.
 */
export function createSaveRunCodeFilesTool(input: {
  bridge: RunCodeSaveBridge
  timeoutMs?: number
}): ToolSet {
  return {
    [SAVE_RUN_CODE_FILES_TOOL_NAME]: withFollowUpTurn(tool({
      description: SAVE_RUN_CODE_FILES_DESCRIPTION,
      inputSchema: zodSchema(z.object({})),
      async execute(_input, { toolCallId }) {
        const result = await input.bridge.waitForSave(
          toolCallId,
          input.timeoutMs,
        )

        return describeRunCodeSaveResult(result)
      },
    })),
  }
}
