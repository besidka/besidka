import type { ToolSet } from 'ai'
import { tool, zodSchema } from 'ai'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { ModelTool } from '#shared/types/providers.d'
import {
  CODE_EXECUTION_MAX_INPUT_FILES,
  isCodeExecutionProvider,
} from '#shared/utils/code-execution'
import { getCodeExecutionNote } from '#shared/utils/code-execution-notes'
import {
  RUN_CODE_REQUEST_DEFAULT_MODE,
  RUN_CODE_REQUEST_REASON_MAX_LENGTH,
  RUN_CODE_REQUEST_TOOL_NAME,
  RUN_CODE_REQUEST_TOOL_PART_TYPE,
} from '#shared/utils/run-code-request'
import {
  TOOL_APPROVAL_PREVIEW_MAX_LENGTH,
  TOOL_PERMISSION_MODES,
} from '#shared/utils/tool-approval-policy'
import type { ToolPermissionMode } from '#shared/utils/tool-approval-policy'
import * as schema from '~~/server/db/schema'
import { GEMINI_2_5_MODEL_PREFIX } from '~~/server/utils/code-execution/send'
import { buildNativeApprovalEntry } from '~~/server/utils/tool-approval/send'
import type { SendToolEntry } from '~~/server/utils/tool-approval/send'

type DbClient = ReturnType<typeof useDb>

export const RUN_CODE_REQUEST_TOOL_DESCRIPTION = [
  'Ask the user to turn on Run code for this message. Run code is the AI',
  'provider\'s own sandbox: it runs code you write to analyze or edit an',
  'attached file (a spreadsheet, a CSV, a document), calculate exactly or',
  'draw a chart. Call it only when the task needs real code execution.',
  'Also call it to make new images as PNG files when the user asks for',
  'images or pictures, Create image is off and the user did not ask for',
  'SVG: never answer such a request with SVG artifacts while this tool is',
  'offered.',
  'Editing a file the user attached (add a column, fix values, change',
  'its contents and give it back) always needs Run code, whatever its',
  'format: call this tool first, and never rebuild the file with',
  'create_document. Without Run code you cannot change an attached file,',
  'so never say you saved, edited or attached a file that no tool made.',
  'Do not call it only to make a new PDF, DOCX, PPTX or XLSX from scratch:',
  'create_document makes those. A document made with create_document in',
  'this chat is not an attached file: change its text, tables or layout',
  'with create_document and revisionOf, without Run code. Call this tool',
  'for such a document only when it needs what create_document cannot do,',
  'such as cropping or editing images or drawing a chart.',
  'Give a short reason in the user\'s language.',
  'The files attached to the current message reach the sandbox by',
  'themselves. When the code needs files from earlier in this chat (an',
  'image the user attached before, a file made in an earlier reply),',
  'pass their file_ids in fileIds, at most 10: take them from the',
  '"(file_id: ...)" lines in the chat, or list the user\'s files.',
  'Without that the sandbox has no earlier files, so never ask the user',
  'to send them again.',
  'After the call, stop: Besidka asks the user or turns Run code on, and',
  'the reply continues with Run code available.',
].join(' ')

export const RUN_CODE_REQUEST_RESULT_TEXT = 'Run code is on for the rest '
  + 'of this reply. Write and run the code now.'

export const RUN_CODE_REQUEST_UNAVAILABLE_TEXT = 'Run code cannot turn on '
  + 'for this message: a Google tool returned content into the chat, or Run '
  + 'code is no longer available to the user. Do not call request_run_code '
  + 'again. Finish the task without Run code and do not claim any code ran.'

export const RUN_CODE_REQUEST_NOT_FOUND_TEXT = 'These file_ids are not '
  + 'files of this chat, so they do not reach the sandbox. Do not say you '
  + 'used them.'

export const RUN_CODE_REQUEST_NO_EARLIER_FILES_TEXT = 'Files from earlier '
  + 'in this chat do not reach the sandbox with this model or while Run code '
  + 'files are off. Work only with the files of the current message, and do '
  + 'not say you used the others.'

export const RUN_CODE_REQUEST_LEFT_OUT_TEXT = 'These files do not fit the '
  + 'sandbox limit of 10 files and 20 MB after the current message\'s '
  + 'attachments, so they do not reach the sandbox. Do not say you used '
  + 'them; ask the user to send fewer files if they are needed.'

export const RUN_CODE_REQUEST_PENDING_TEXT = 'Run code turns on now. Stop '
  + 'here; the reply continues with Run code in a moment.'

const RUN_CODE_REQUEST_FALLBACK_SUMMARY = 'Turn on Run code for this message.'

const runCodeRequestInputSchema = z.object({
  reason: z.string()
    .trim()
    .min(1)
    .max(RUN_CODE_REQUEST_REASON_MAX_LENGTH)
    .describe('Why this task needs Run code, in one short sentence.'),
  fileIds: z.array(z.string().trim().min(1).max(128))
    .max(CODE_EXECUTION_MAX_INPUT_FILES)
    .optional()
    .describe('file_ids of earlier files of this chat the code needs. '
      + 'Leave out for files attached to the current message.'),
})

function isPermissionMode(value: string): value is ToolPermissionMode {
  return (TOOL_PERMISSION_MODES as readonly string[]).includes(value)
}

/**
 * Whether a send may offer `request_run_code`: Run code is available to the
 * user (the `code-execution` flag with its Labs opt-in) on a direct
 * Anthropic, OpenAI or Google model that runs it, the user did not turn it
 * on for this message, tool approvals are on (the request is answered on an
 * approval card, or by the user's Always allow), the user did not set the
 * request to Blocked, and the chat holds no Google tool content, which keeps
 * Run code off. Gemini 2.5 runs Run code only without other tools, so it is
 * never offered there.
 */
export function canOfferRunCodeRequest(input: {
  isCodeExecutionActive: boolean
  isToolApprovalsActive: boolean
  isToolCallingAllowed: boolean
  gatewayId: unknown
  providerId: unknown
  modelId: string | undefined
  modelTools: readonly string[] | undefined
  requestedTools: readonly ModelTool[]
  holdsGoogleToolContent: boolean
  mode: ToolPermissionMode
}): boolean {
  return input.isCodeExecutionActive
    && input.isToolApprovalsActive
    && input.isToolCallingAllowed
    && !input.gatewayId
    && isCodeExecutionProvider(input.providerId)
    && (input.modelTools ?? []).includes('code_execution')
    && !input.modelId?.startsWith(GEMINI_2_5_MODEL_PREFIX)
    && !input.requestedTools.includes('code_execution')
    && !input.holdsGoogleToolContent
    && input.mode !== 'blocked'
}

/**
 * The code execution gate of a send when the user set Run code to Blocked
 * (BES-639): Run code never runs in chats, also when the user turned it on
 * in the "+" menu, so a stale client cannot run it. The send route applies
 * it to every request of a message (the first request, approval resumes,
 * `{ continue }` rounds and a regenerate). `mode` is null when the setting
 * does not apply (tool approvals off), which keeps the gate as it is.
 */
export function withholdCodeExecutionForBlockedMode<
  Gate extends { tools: string[], active: boolean, filesActive: boolean },
>(gate: Gate, mode: ToolPermissionMode | null): Gate {
  if (mode !== 'blocked') {
    return gate
  }

  return {
    ...gate,
    tools: gate.tools.filter(tool => tool !== 'code_execution'),
    active: false,
    filesActive: false,
  }
}

/**
 * The `request_run_code` tool. Its call only records that the user turned
 * Run code on (`onRun`, and its `on` output, which `hasTurnedOnRunCode`
 * reads): the sandbox starts in the continuation that the approval or the
 * Always allow round runs, never inside this call.
 * `isRunCodeOn` says whether the current send already runs with Run code,
 * which changes what the model is told to do next. `isUnavailable` is read
 * when the call runs: once a Google tool returned content into the chat or
 * the send, the next send would withhold Run code (BES-519), and a resume
 * after an approval whose gate came out off (the user left the Labs opt-in
 * meanwhile) has no Run code either, so the call turns nothing on and tells
 * the model so.
 */
export function createRunCodeRequestTool(input: {
  isRunCodeOn: boolean
  isUnavailable: () => boolean
  onRun: () => Promise<void>
  resolveFiles?: (fileIds: string[]) => Promise<{
    names: string[]
    notFoundIds: string[]
    leftOutNames?: string[]
  }>
}): ToolSet {
  return {
    [RUN_CODE_REQUEST_TOOL_NAME]: tool({
      description: RUN_CODE_REQUEST_TOOL_DESCRIPTION,
      inputSchema: zodSchema(runCodeRequestInputSchema),
      async execute(callInput) {
        if (input.isUnavailable()) {
          return {
            status: 'unavailable',
            message: RUN_CODE_REQUEST_UNAVAILABLE_TEXT,
          }
        }

        await input.onRun()

        const message = input.isRunCodeOn
          ? RUN_CODE_REQUEST_RESULT_TEXT
          : RUN_CODE_REQUEST_PENDING_TEXT
        const fileIds = readRunCodeRequestCallFileIds(callInput)

        if (fileIds.length === 0) {
          return { status: 'on', message }
        }

        if (!input.resolveFiles) {
          return {
            status: 'on',
            message,
            sandboxFiles: [],
            earlierFilesNote: RUN_CODE_REQUEST_NO_EARLIER_FILES_TEXT,
          }
        }

        const resolved = await input.resolveFiles(fileIds)
        const leftOutNames = resolved.leftOutNames ?? []

        return {
          status: 'on',
          message,
          sandboxFiles: resolved.names,
          ...(resolved.notFoundIds.length > 0
            ? {
              notFound: resolved.notFoundIds,
              notFoundNote: RUN_CODE_REQUEST_NOT_FOUND_TEXT,
            }
            : {}),
          ...(leftOutNames.length > 0
            ? {
              leftOut: leftOutNames,
              leftOutNote: RUN_CODE_REQUEST_LEFT_OUT_TEXT,
            }
            : {}),
        }
      },
    }),
  }
}

function readReason(input: unknown): string {
  if (typeof input !== 'object' || input === null) {
    return ''
  }

  const { reason } = input as { reason?: unknown }

  return typeof reason === 'string' ? reason.trim() : ''
}

export function readRunCodeRequestCallFileIds(input: unknown): string[] {
  if (typeof input !== 'object' || input === null) {
    return []
  }

  const { fileIds } = input as { fileIds?: unknown }

  if (!Array.isArray(fileIds)) {
    return []
  }

  return [...new Set(fileIds.filter((fileId): fileId is string => {
    return typeof fileId === 'string' && fileId.length > 0
  }))].slice(0, CODE_EXECUTION_MAX_INPUT_FILES)
}

/**
 * The summary line of a `request_run_code` call that names earlier files:
 * the model's reason, then the names of the files of this chat that will
 * reach the sandbox, so the user sees what is shared before answering. An
 * id that is not a file of this chat is counted, never named.
 */
export function describeRunCodeRequestFiles(input: {
  reason: string
  names: readonly string[]
  notFound: number
  leftOut?: number
  unavailable?: boolean
}): string {
  const lines = [input.reason || RUN_CODE_REQUEST_FALLBACK_SUMMARY]

  if (input.unavailable) {
    lines.push('Files from earlier in this chat are not shared with this '
      + 'model.')

    return lines.join(' ')
  }

  if (input.names.length > 0) {
    lines.push(`Files from earlier in this chat: ${input.names.join(', ')}.`)
  }

  if (input.notFound > 0) {
    lines.push(input.notFound === 1
      ? '1 file was not found in this chat and will not be shared.'
      : `${input.notFound} files were not found in this chat and will `
        + 'not be shared.')
  }

  const leftOut = input.leftOut ?? 0

  if (leftOut > 0) {
    lines.push(leftOut === 1
      ? '1 file does not fit the 10 files and 20 MB limit and will not be '
      + 'shared.'
      : `${leftOut} files do not fit the 10 files and 20 MB limit and will `
        + 'not be shared.')
  }

  return lines.join(' ')
}

/**
 * The approval entry of `request_run_code`: the user's stored mode, the
 * model's reason as the summary line, and the provider's cost note as the
 * preview, so the card says what turning it on costs before the user
 * answers. It replaces the first-use confirmation of the composer toggle.
 * A call that names earlier files gets their names on the card through
 * `resolveFileNames` (BES-560); without it (Gemini, or Run code files off)
 * the card says that earlier files are not shared.
 */
export function buildRunCodeRequestApprovalEntry(input: {
  mode: ToolPermissionMode
  providerId: string | null | undefined
  publicConfig: Record<string, unknown>
  isOrganizationKey?: boolean
  resolveFileNames?: (
    fileIds: string[],
  ) => Promise<{ names: string[], notFound: number, leftOut?: number }>
}): SendToolEntry {
  const entry = buildNativeApprovalEntry(RUN_CODE_REQUEST_TOOL_NAME)
  const note = getCodeExecutionNote(
    input.providerId,
    input.publicConfig,
    input.isOrganizationKey,
  )
  const resolveFileNames = input.resolveFileNames

  return {
    ...entry,
    permissionMode: input.mode,
    summarize: (callInput) => {
      return readReason(callInput) || entry.summary
    },
    describe: async (callInput: unknown) => {
      const fileIds = readRunCodeRequestCallFileIds(callInput)

      if (fileIds.length === 0) {
        return null
      }

      if (!resolveFileNames) {
        return describeRunCodeRequestFiles({
          reason: readReason(callInput),
          names: [],
          notFound: 0,
          unavailable: true,
        })
      }

      const resolved = await resolveFileNames(fileIds)

      return describeRunCodeRequestFiles({
        reason: readReason(callInput),
        names: resolved.names,
        notFound: resolved.notFound,
        leftOut: resolved.leftOut,
      })
    },
    preview: () => note.slice(0, TOOL_APPROVAL_PREVIEW_MAX_LENGTH),
  }
}

/**
 * The user's mode for `request_run_code`, stored as a
 * `besidka_tool_permissions` row under the tool name (no migration, and the
 * account purge and the restore reset of "allow" already cover the table).
 * No row is the default "ask"; an unknown value reads as Blocked.
 */
export async function loadRunCodeRequestMode(
  userId: number,
  db: DbClient = useDb(),
): Promise<ToolPermissionMode> {
  const [row] = await db.select({ mode: schema.besidkaToolPermissions.mode })
    .from(schema.besidkaToolPermissions)
    .where(and(
      eq(schema.besidkaToolPermissions.userId, userId),
      eq(schema.besidkaToolPermissions.toolName, RUN_CODE_REQUEST_TOOL_NAME),
    ))
    .limit(1)

  if (!row) {
    return RUN_CODE_REQUEST_DEFAULT_MODE
  }

  return isPermissionMode(row.mode) ? row.mode : 'blocked'
}

export async function setRunCodeRequestMode(
  userId: number,
  mode: ToolPermissionMode,
  db: DbClient = useDb(),
): Promise<void> {
  await db.insert(schema.besidkaToolPermissions)
    .values({ userId, toolName: RUN_CODE_REQUEST_TOOL_NAME, mode })
    .onConflictDoUpdate({
      target: [
        schema.besidkaToolPermissions.userId,
        schema.besidkaToolPermissions.toolName,
      ],
      set: { mode, updatedAt: new Date() },
    })
}

/**
 * Whether a reply already turned Run code on: one of its parts is a
 * `request_run_code` call that answered `on`. Every later continuation of
 * that reply (the next tool round, another approval) keeps Run code on,
 * while the stored user message keeps the tools the user chose, so a
 * regenerate, an edit or a resend starts with Run code off again.
 */
export function hasTurnedOnRunCode(parts: readonly unknown[]): boolean {
  return parts.some((part) => {
    if (typeof part !== 'object' || part === null) {
      return false
    }

    const { type, state, output } = part as {
      type?: unknown
      state?: unknown
      output?: unknown
    }

    return type === RUN_CODE_REQUEST_TOOL_PART_TYPE
      && state === 'output-available'
      && typeof output === 'object'
      && output !== null
      && (output as { status?: unknown }).status === 'on'
  })
}
