import type { ModelMessage, UIMessageChunk } from 'ai'
import { getCodeExecutionSkipReasonText } from '#shared/utils/code-execution'
import type {
  SearchAnswerContinuationResult,
  SearchAnswerContinuationRun,
} from '~~/server/utils/ai/search-answer-continuation'
import type { CodeExecutionEndOfStepFiles } from '~~/server/utils/code-execution/stream'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { sumLanguageModelUsages } from '~~/server/utils/ai/message-usage'

export const SKIPPED_FILES_SUMMARY_MAX_NAMES = 40
export const SKIPPED_FILES_SUMMARY_MAX_REPLY_CHARS = 12_000

export const SKIPPED_FILES_SUMMARY_INSTRUCTIONS = 'You are finishing your '
  + 'own reply in a chat. Your code made files, and they were saved only '
  + 'after you wrote the reply, so the reply may say that files are ready '
  + 'that were not saved. Write one to three short sentences. If the reply '
  + 'says that all files, or any file listed as not saved, were saved or are '
  + 'ready, open with a plain correction of that claim, such as "Correction: '
  + 'not all files were saved." Then tell the user which files were not '
  + 'saved and why, and what they can do next '
  + '(for example, ask for the rest in a new message). Do not repeat the '
  + 'rest of the reply, do not apologize at length, and do not call tools. '
  + 'Write in the language of the reply.'

export interface SkippedFilesSummaryOutcome {
  ran: boolean
  producedText: boolean
  skipped: number
  error?: string
  continuation?: SearchAnswerContinuationResult
}

function listNames(names: string[]): string {
  const shown = names.slice(0, SKIPPED_FILES_SUMMARY_MAX_NAMES)
  const rest = names.length - shown.length

  return rest > 0
    ? `${shown.join(', ')} and ${rest} more`
    : shown.join(', ')
}

/**
 * The prompt of the summary step: the user's request as text, the reply as
 * the model wrote it, and the real list of saved and skipped files. Files
 * and tool history are left out: the step only corrects the text.
 */
export function buildSkippedFilesSummaryMessages(input: {
  userText: string
  replyText: string
  files: CodeExecutionEndOfStepFiles
}): ModelMessage[] {
  const skippedLines = input.files.skipped.map((file) => {
    return `- ${file.filename}: `
      + getCodeExecutionSkipReasonText(file.reason)
  })
  const savedText = input.files.saved.length > 0
    ? `Saved (${input.files.saved.length}): ${listNames(input.files.saved)}`
    : 'Saved: none'
  const report = [
    'The files of your reply are now saved.',
    savedText,
    `Not saved (${input.files.skipped.length}):`,
    ...skippedLines.slice(0, SKIPPED_FILES_SUMMARY_MAX_NAMES),
    ...(skippedLines.length > SKIPPED_FILES_SUMMARY_MAX_NAMES
      ? [`- and ${skippedLines.length - SKIPPED_FILES_SUMMARY_MAX_NAMES} more`]
      : []),
    'Only the saved files exist for the user. Finish your reply now.',
  ].join('\n')
  const replyText = input.replyText.trim().slice(
    -SKIPPED_FILES_SUMMARY_MAX_REPLY_CHARS,
  )

  return [
    {
      role: 'user',
      content: input.userText.trim() || '(the user sent files only)',
    },
    {
      role: 'assistant',
      content: replyText || '(no text yet)',
    },
    { role: 'user', content: report },
  ]
}

/**
 * The text of the user's request in the model prompt: the last user
 * message whose text is not one of `ignoredTexts` (a round's "continue"
 * turn), capped like the reply.
 */
export function readLastUserText(
  messages: readonly ModelMessage[],
  ignoredTexts: readonly string[] = [],
): string {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]

    if (message?.role !== 'user') {
      continue
    }

    const text = typeof message.content === 'string'
      ? message.content
      : message.content
        .flatMap((part) => {
          return part.type === 'text' ? [part.text] : []
        })
        .join('\n')

    if (ignoredTexts.includes(text.trim())) {
      continue
    }

    return text.slice(0, SKIPPED_FILES_SUMMARY_MAX_REPLY_CHARS)
  }

  return ''
}

/**
 * The extra steps of one send for usage and cost: the search answer
 * continuation and the skipped files summary, either of which may be
 * missing.
 */
export function mergeContinuationResults(
  first: SearchAnswerContinuationResult | undefined,
  second: SearchAnswerContinuationResult | undefined,
): SearchAnswerContinuationResult | undefined {
  if (!first || !second) {
    return first ?? second
  }

  return {
    usage: sumLanguageModelUsages([first.usage, second.usage]),
    steps: [...first.steps, ...second.steps],
    finishReason: second.finishReason,
  }
}

function isVisibleTextDelta(chunk: UIMessageChunk): boolean {
  return chunk.type === 'text-delta' && chunk.delta.trim().length > 0
}

/**
 * When the files of a Run code reply were saved after its text and some of
 * them were skipped (the file or size limit, a failed download), the reply
 * may already say "all files are ready". Right before the `finish` chunk
 * this runs one short tool-less step that gets the real list and adds an
 * honest note to the same reply (BES-574). A reply that failed, was
 * stopped or waits for an approval gets no step: it is not finished.
 *
 * Text of the reply is collected on the way, so the step knows what was
 * said. The step's own `error` and `abort` chunks are never forwarded, any
 * part it left open is closed, and the `finish` chunk always follows.
 */
export function withSkippedFilesSummary(input: {
  stream: ReadableStream<UIMessageChunk>
  getFiles: () => CodeExecutionEndOfStepFiles
  isPaused: () => boolean
  startSummary: (messages: ModelMessage[]) => SearchAnswerContinuationRun
  userText: string
  buildFinishMessageMetadata: (
    continuation: SearchAnswerContinuationResult,
  ) => unknown
}): {
  stream: ReadableStream<UIMessageChunk>
  getOutcome: () => SkippedFilesSummaryOutcome
} {
  const outcome: SkippedFilesSummaryOutcome = {
    ran: false,
    producedText: false,
    skipped: 0,
  }
  let replyText = ''
  let hadError = false
  let wasAborted = false

  async function runSummary(
    controller: TransformStreamDefaultController<UIMessageChunk>,
    files: CodeExecutionEndOfStepFiles,
  ) {
    const openTextIds = new Set<string>()
    let reader: ReadableStreamDefaultReader<UIMessageChunk> | undefined
    let run: SearchAnswerContinuationRun | undefined

    outcome.ran = true

    try {
      run = input.startSummary(buildSkippedFilesSummaryMessages({
        userText: input.userText,
        replyText,
        files,
      }))
      reader = run.stream.getReader()

      while (true) {
        const { done, value } = await reader.read()

        if (done) {
          break
        }

        if (value.type === 'error') {
          outcome.error ??= value.errorText

          continue
        }

        if (value.type === 'abort') {
          outcome.error ??= value.reason ?? 'aborted'

          continue
        }

        if (
          value.type !== 'text-start'
          && value.type !== 'text-delta'
          && value.type !== 'text-end'
        ) {
          continue
        }

        if (value.type === 'text-start') {
          openTextIds.add(value.id)
        }

        if (value.type === 'text-end') {
          openTextIds.delete(value.id)
        }

        if (isVisibleTextDelta(value)) {
          outcome.producedText = true
        }

        controller.enqueue(value)
      }
    } catch (exception) {
      outcome.error ??= exceptionMessage(exception)
    } finally {
      await reader?.cancel().catch(() => {
        return undefined
      })

      for (const id of openTextIds) {
        controller.enqueue({ type: 'text-end', id })
      }
    }

    if (!run) {
      return
    }

    try {
      outcome.continuation = await run.settle()
    } catch (exception) {
      outcome.error ??= exceptionMessage(exception)

      const usage = await run.settleUsage?.().catch(() => {
        return undefined
      })

      if (usage) {
        outcome.continuation = {
          usage,
          steps: [{ usage }],
          finishReason: undefined,
        }
      }
    }
  }

  const stream = input.stream.pipeThrough(new TransformStream<
    UIMessageChunk,
    UIMessageChunk
  >({
    async transform(chunk, controller) {
      if (chunk.type === 'text-delta') {
        replyText += chunk.delta
      }

      if (chunk.type === 'error') {
        hadError = true
      }

      if (chunk.type === 'abort') {
        wasAborted = true
      }

      if (chunk.type !== 'finish') {
        controller.enqueue(chunk)

        return
      }

      const files = input.getFiles()

      outcome.skipped = files.skipped.length

      if (
        files.skipped.length === 0
        || hadError
        || wasAborted
        || input.isPaused()
      ) {
        controller.enqueue(chunk)

        return
      }

      await runSummary(controller, files)

      if (!outcome.continuation) {
        controller.enqueue(chunk)

        return
      }

      controller.enqueue({
        ...chunk,
        messageMetadata: input.buildFinishMessageMetadata(
          outcome.continuation,
        ),
      })
    },
  }))

  return {
    stream,
    getOutcome: () => outcome,
  }
}
