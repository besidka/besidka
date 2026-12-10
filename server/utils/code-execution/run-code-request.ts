import type { ToolSet } from 'ai'
import { tool, zodSchema } from 'ai'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { ModelTool } from '#shared/types/providers.d'
import { isCodeExecutionProvider } from '#shared/utils/code-execution'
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
  'After the call, stop: Besidka asks the user or turns Run code on, and',
  'the reply continues with Run code available.',
].join(' ')

export const RUN_CODE_REQUEST_RESULT_TEXT = 'Run code is on for the rest '
  + 'of this reply. Write and run the code now.'

export const RUN_CODE_REQUEST_UNAVAILABLE_TEXT = 'Run code cannot turn on '
  + 'for this message: a Google tool returned content into the chat, or Run '
  + 'code is no longer available to the user. Do not call request_run_code '
  + 'again. Finish the task without Run code and do not claim any code ran.'

export const RUN_CODE_REQUEST_PENDING_TEXT = 'Run code turns on now. Stop '
  + 'here; the reply continues with Run code in a moment.'

const runCodeRequestInputSchema = z.object({
  reason: z.string()
    .trim()
    .min(1)
    .max(RUN_CODE_REQUEST_REASON_MAX_LENGTH)
    .describe('Why this task needs Run code, in one short sentence.'),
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
 * request to Off, and the chat holds no Google tool content, which keeps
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
}): ToolSet {
  return {
    [RUN_CODE_REQUEST_TOOL_NAME]: tool({
      description: RUN_CODE_REQUEST_TOOL_DESCRIPTION,
      inputSchema: zodSchema(runCodeRequestInputSchema),
      async execute() {
        if (input.isUnavailable()) {
          return {
            status: 'unavailable',
            message: RUN_CODE_REQUEST_UNAVAILABLE_TEXT,
          }
        }

        await input.onRun()

        return {
          status: 'on',
          message: input.isRunCodeOn
            ? RUN_CODE_REQUEST_RESULT_TEXT
            : RUN_CODE_REQUEST_PENDING_TEXT,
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

/**
 * The approval entry of `request_run_code`: the user's stored mode, the
 * model's reason as the summary line, and the provider's cost note as the
 * preview, so the card says what turning it on costs before the user
 * answers. It replaces the first-use confirmation of the composer toggle.
 */
export function buildRunCodeRequestApprovalEntry(input: {
  mode: ToolPermissionMode
  providerId: string | null | undefined
  publicConfig: Record<string, unknown>
}): SendToolEntry {
  const entry = buildNativeApprovalEntry(RUN_CODE_REQUEST_TOOL_NAME)
  const note = getCodeExecutionNote(input.providerId, input.publicConfig)

  return {
    ...entry,
    permissionMode: input.mode,
    summarize: (callInput) => {
      return readReason(callInput) || entry.summary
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
