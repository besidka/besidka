import { tool } from 'ai'
import type { ToolSet } from 'ai'
import type { KVNamespace } from '@cloudflare/workers-types'
import { createError } from 'evlog'
import { z } from 'zod'
import { buildDriveFileLink, sanitizeDriveFileName } from '#shared/utils/google-drive'
import {
  GOOGLE_DRIVE_FILE_REFERENCE_KIND,
  GOOGLE_DRIVE_LIST_TOOL_NAME,
  GOOGLE_DRIVE_READ_TOOL_NAME,
  GOOGLE_DRIVE_SAVE_TOOL_NAME,
} from '#shared/utils/google-drive-tools'
import {
  GOOGLE_DOCS_EDIT_MAX_CHANGES,
  GOOGLE_DOCS_EDIT_TOOL_NAME,
  GOOGLE_DOCS_EDIT_TRUST_NOTE,
  GOOGLE_DOCS_FIND_MAX_UNITS,
  GOOGLE_DOCS_REPLACE_MAX_UNITS,
  GOOGLE_DOCS_REPLACE_TOOL_NAME,
  GOOGLE_DOCS_SUGGEST_SHARED_TOOL_NAME,
  GOOGLE_DOCS_TEXT_MAX_UNITS,
  validateDocsEditChanges,
  validateDocsReplaceContent,
} from '#shared/utils/google-docs-edit'
import { quoteText } from '~~/server/utils/besidka-tools/summary'
import { withFollowUpTurn } from '~~/server/utils/ai/tool-loop'
import type { LoggerLike } from '~~/server/utils/files/logger'
import {
  editGoogleDoc,
  replaceGoogleDocContent,
} from '~~/server/utils/google/docs-edit'
import type {
  GoogleDocsFailure,
  GoogleDocsSuggestAccess,
} from '~~/server/utils/google/docs-edit'
import type { GoogleDocsEditFailureCode } from '~~/server/utils/google/docs-edit-messages'
import { readPickedEditTarget } from '~~/server/utils/google/edit-target'
import type { GoogleEditTarget } from '~~/server/utils/google/edit-target'
import type { GoogleToolClients } from '~~/server/utils/google/tool-client'
import type { GoogleSendGuard } from '~~/server/utils/google/send-guard'
import {
  GOOGLE_UNCONFIRMED_WRITE_MESSAGE,
  googleReasonForLog,
  markGoogleToolFailure,
} from '~~/server/utils/google/tool-call-log'
import type { GoogleToolCallOutcome } from '~~/server/utils/google/tool-call-log'
import {
  googleToolModelOutput as toModelOutput,
  hashGoogleTool as hashTool,
} from '~~/server/utils/google/tool-output'
import type {
  GoogleToolOutput,
  GoogleToolReference,
} from '~~/server/utils/tool-approval/google'
import type { GoogleSendTools } from '~~/server/utils/tool-approval/google-send-candidates'
import { buildGoogleApprovalEntry } from '~~/server/utils/tool-approval/send'
import type { SpaceId } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

const FILE_ID_INPUT_MAX = 200

const EDIT_DESCRIPTION = 'Change ONE Google Doc the user picked from Google '
  + 'Drive, in place, as suggestions the user accepts or rejects in Google '
  + 'Docs. Only Google Docs the user owns that are not shared with anyone '
  + 'and not on a shared drive can be changed; for any other Google Doc use '
  + `${GOOGLE_DOCS_SUGGEST_SHARED_TOOL_NAME}. First read the document with `
  + `${GOOGLE_DRIVE_READ_TOOL_NAME}, then send every change in one call (at `
  + `most ${GOOGLE_DOCS_EDIT_MAX_CHANGES}), in any order: never compute `
  + 'positions, Besidka finds each quoted text in the live document. Each '
  + 'change quotes text exactly as it is now, inside one paragraph, as '
  + 'plain document text without Markdown markers (no #, - or 1. in front '
  + 'of a heading or list item): replace '
  + '(find, replaceWith, all for every match), insert_after (anchor: text '
  + 'of the paragraph to insert a new paragraph after; text: the new '
  + 'paragraph, line breaks make several) or delete (find: removes that '
  + 'text; quoting a whole paragraph removes the paragraph). A quoted text '
  + 'must appear exactly once unless all is true. The user is asked before '
  + 'the call unless they always allow it. When the changes cannot be expressed this way (a new '
  + 'structure, most of the document rewritten), use '
  + `${GOOGLE_DOCS_REPLACE_TOOL_NAME} instead, and only after telling the `
  + 'user what a full replace loses. For any file that is not a '
  + `Google Doc, save a corrected copy with ${GOOGLE_DRIVE_SAVE_TOOL_NAME}. `
  + GOOGLE_DOCS_EDIT_TRUST_NOTE

const SUGGEST_SHARED_DESCRIPTION = 'Suggest changes in ONE Google Doc the '
  + 'user picked from Google Drive that is shared with other people, owned by '
  + 'someone else or on a shared drive. Works when the user may edit the Doc '
  + 'or comment on it. The changes are only suggestions: the owner or an '
  + 'editor accepts or rejects them in Google Docs. Everyone who can open '
  + 'the Doc with comment or edit access sees them at once, and Google may '
  + 'email the owner. So send only what the user asked to put into this Doc. '
  + 'Never add anything from their mail, calendar, other files, memory or '
  + 'other chats unless the user asked for exactly that in this Doc. The '
  + 'user is asked before every call. First read the document with '
  + `${GOOGLE_DRIVE_READ_TOOL_NAME}, then send every change in one call (at `
  + `most ${GOOGLE_DOCS_EDIT_MAX_CHANGES}). The changes have the same form `
  + `as in ${GOOGLE_DOCS_EDIT_TOOL_NAME}: each quotes text exactly as it is `
  + 'now, once in the document, inside one paragraph, without Markdown '
  + 'markers. '
  + GOOGLE_DOCS_EDIT_TRUST_NOTE

const REPLACE_DESCRIPTION = 'Replace the WHOLE content of ONE Google Doc the '
  + 'user picked from Google Drive with new content in Markdown. A fallback '
  + `only: use ${GOOGLE_DOCS_EDIT_TOOL_NAME} whenever the change can be `
  + 'written as quoted replacements, insertions or deletions. Only Google '
  + 'Docs the user owns that are not shared with anyone and not on a shared '
  + 'drive. A full replace loses things: comments lose the text they point '
  + 'at, pending suggestions are removed, and smart chips, images, drawings '
  + 'and some formatting become plain text; the old content stays in the '
  + 'version history in Google Docs. Tell the user this in your reply '
  + 'before calling. The user is asked before every call and sees the new '
  + `content in full. At most ${GOOGLE_DOCS_REPLACE_MAX_UNITS} characters. `
  + 'Put a blank line between blocks (headings, paragraphs, lists, '
  + 'tables). Images and HTML are refused, and links may only use http, '
  + 'https or mailto. '
  + GOOGLE_DOCS_EDIT_TRUST_NOTE

const fileIdSchema = z
  .string()
  .max(FILE_ID_INPUT_MAX)
  .describe('Besidka file_id of the picked or attached Google Doc, from '
    + `${GOOGLE_DRIVE_LIST_TOOL_NAME}. The Google Drive id from its link `
    + 'is accepted too')

const findSchema = z.string().min(1).max(GOOGLE_DOCS_FIND_MAX_UNITS)
const textSchema = z.string().max(GOOGLE_DOCS_TEXT_MAX_UNITS)

const changeSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('replace'),
    find: findSchema.describe('Text to replace, exactly as in the document'),
    replaceWith: textSchema.describe('New text; empty removes the text'),
    all: z
      .boolean()
      .optional()
      .describe('true replaces every match. Default false'),
  }).strict(),
  z.object({
    type: z.literal('insert_after'),
    anchor: findSchema.describe('Text of the paragraph to insert after'),
    text: textSchema.min(1).describe('The new paragraph or paragraphs'),
  }).strict(),
  z.object({
    type: z.literal('delete'),
    find: findSchema.describe('Text to remove; a whole paragraph removes '
      + 'the paragraph'),
  }).strict(),
])

const editInputSchema = z.object({
  fileId: fileIdSchema,
  changes: z.array(changeSchema).min(1).max(GOOGLE_DOCS_EDIT_MAX_CHANGES),
}).strict().superRefine((callInput, context) => {
  const changes = validateDocsEditChanges(callInput.changes)

  if (!changes.ok) {
    context.addIssue({
      code: 'custom',
      path: ['changes'],
      message: changes.message,
    })
  }
})

const replaceInputSchema = z.object({
  fileId: fileIdSchema,
  content: z
    .string()
    .min(1)
    .max(GOOGLE_DOCS_REPLACE_MAX_UNITS)
    .describe('The whole new content of the document, in Markdown'),
}).strict().superRefine((value, context) => {
  const result = validateDocsReplaceContent(value.content)

  if (!result.ok) {
    context.addIssue({ code: 'custom', message: result.message })
  }
})

export interface GoogleDocsToolsInput {
  db: DbClient
  kv: KVNamespace
  userId: number
  organizationId: SpaceId
  guard: GoogleSendGuard
  clients: GoogleToolClients
  logger: LoggerLike
  onWrite?: (driveFileId: string) => void
}

const TOKEN_OUTCOME: Readonly<
  Partial<Record<GoogleDocsEditFailureCode, GoogleToolCallOutcome>>
> = {
  not_connected: 'not_connected',
  reauthorize: 'needs_reauth',
}

const INVALID_INPUT_STATUS = 400
const SERVER_ERROR_STATUS_FLOOR = 500

const FAILURE_STATUS: Readonly<Record<GoogleDocsEditFailureCode, number>> = {
  not_found: 404,
  not_google_doc: 400,
  not_own_unshared: 403,
  no_edit_access: 403,
  no_suggest_access: 403,
  api_disabled: 403,
  api_disabled_own: 403,
  google_refused: 403,
  not_connected: 409,
  reauthorize: 409,
  too_large: 413,
  changed: 409,
  rate_limited: 429,
  unavailable: 503,
  failed: 502,
  not_found_text: 422,
  ambiguous: 422,
  too_many_matches: 422,
  overlap: 422,
  unreadable: 502,
}

function createToolError(message: string, status: number) {
  return createError({
    message,
    status,
    why: 'The Google Docs tool could not complete the call.',
    fix: 'Tell the user what happened in plain words.',
  })
}

function invalidInputFailure(message: string) {
  return markGoogleToolFailure(
    createToolError(message, INVALID_INPUT_STATUS),
    { outcome: 'invalid_input', code: 'invalid_input' },
  )
}

/**
 * Only a write that Google did not answer clearly may or may not have
 * happened: a 5xx or an unknown failure on the batch or upload itself.
 */
function isUnconfirmedWrite(failure: GoogleDocsFailure): boolean {
  return failure.step === 'write'
    && failure.code === 'failed'
    && (
      failure.httpStatus === undefined
      || failure.httpStatus >= SERVER_ERROR_STATUS_FLOOR
    )
}

/**
 * The error a failed Docs call throws. A token problem keeps its own
 * outcome, an unclear write stays `http_error` (stored as "may or may not
 * have been made"), and every other failure is a definite refusal: nothing
 * was changed, and the stored sentence says why (`refused`).
 */
function docsFailure(failure: GoogleDocsFailure) {
  const isUnconfirmed = isUnconfirmedWrite(failure)
  const error = createToolError(
    isUnconfirmed ? GOOGLE_UNCONFIRMED_WRITE_MESSAGE : failure.message,
    FAILURE_STATUS[failure.code],
  )
  const reason = googleReasonForLog(failure.reason)
  const google = {
    ...(failure.httpStatus === undefined
      ? {}
      : { httpStatus: failure.httpStatus }),
    ...(reason ? { reason } : {}),
  }
  const tokenOutcome = TOKEN_OUTCOME[failure.code]

  if (tokenOutcome) {
    return markGoogleToolFailure(error, {
      outcome: tokenOutcome,
      code: failure.code,
    })
  }

  if (isUnconfirmed) {
    return markGoogleToolFailure(error, {
      outcome: 'http_error',
      code: failure.code,
      ...google,
    })
  }

  return markGoogleToolFailure(error, {
    outcome: 'refused',
    code: failure.code,
    ...google,
    ...(failure.changeIndex === undefined
      ? {}
      : { changeIndex: failure.changeIndex }),
  })
}

function failureAttributes(
  failure: GoogleDocsFailure,
): Record<string, unknown> {
  const reason = googleReasonForLog(failure.reason)

  return {
    step: failure.step,
    ...(failure.httpStatus === undefined
      ? {}
      : { httpStatus: failure.httpStatus }),
    ...(reason ? { reason } : {}),
  }
}

function referenceOf(target: GoogleEditTarget): GoogleToolReference {
  return {
    id: target.driveFileId,
    kind: GOOGLE_DRIVE_FILE_REFERENCE_KIND,
    title: target.name,
    link: buildDriveFileLink(target.driveFileId),
  }
}

function asFileId(value: unknown): string | null {
  const fileId = (value as { fileId?: unknown } | null)?.fileId

  return typeof fileId === 'string' ? fileId : null
}

function countChanges(value: unknown): number {
  const changes = (value as { changes?: unknown } | null)?.changes

  return Array.isArray(changes) ? changes.length : 0
}

/**
 * The in-place Google Docs tools of a send (BES-538): targeted suggestions
 * in the user's own unshared Doc (`google__docs_edit`), the full-replace
 * fallback for the same Docs (`google__docs_replace`), and suggestions in a
 * Doc other people can open (`google__docs_suggest_shared`, BES-554). All
 * are writes. On Besidka's client they use
 * the `drive.file` grant of a picked file and ask every time. When the
 * user's own client holds Change files access they run there, and only then
 * can the user set the first two to Always allow (BES-651). The shared one
 * asks every time on both clients, because other people see what it writes.
 * The Drive id comes from the user's picked `files` row. A live Drive check
 * before every write refuses, for the first two, a Doc that is not the
 * user's own, unshared and outside a shared drive, and for the shared one a
 * Doc the user can only view. No answer carries document text.
 */
export async function buildGoogleDocsTools(
  input: GoogleDocsToolsInput,
): Promise<GoogleSendTools> {
  const {
    db,
    kv,
    userId,
    organizationId,
    logger,
    clients,
    guard,
    onWrite,
  } = input
  const { serialized, consumeCall } = guard
  const hashes = {
    edit: await hashTool(
      GOOGLE_DOCS_EDIT_TOOL_NAME,
      EDIT_DESCRIPTION,
      editInputSchema,
      'write',
    ),
    suggestShared: await hashTool(
      GOOGLE_DOCS_SUGGEST_SHARED_TOOL_NAME,
      SUGGEST_SHARED_DESCRIPTION,
      editInputSchema,
      'write',
    ),
    replace: await hashTool(
      GOOGLE_DOCS_REPLACE_TOOL_NAME,
      REPLACE_DESCRIPTION,
      replaceInputSchema,
      'write',
    ),
  }

  const buildSuggestTool = (options: {
    toolName: string
    description: string
    access: GoogleDocsSuggestAccess
    reviewNote: string
  }) => withFollowUpTurn(tool({
    description: options.description,
    inputSchema: editInputSchema,
    toModelOutput,
    execute: callInput => serialized(async () => {
      consumeCall()

      const changes = validateDocsEditChanges(callInput.changes)

      if (!changes.ok) {
        throw invalidInputFailure(changes.message)
      }

      const result = await editGoogleDoc({
        db,
        kv,
        userId,
        organizationId,
        fileId: callInput.fileId,
        changes: changes.value,
        logger,
        access: options.access,
        token: clients.tokenOf(options.toolName),
        onWrite,
      })

      logger.set({
        attributes: {
          googleDocsEdit: {
            changes: changes.value.length,
            ...(options.access === 'shared' ? { shared: true } : {}),
            outcome: result.status === 'ok' ? 'ok' : result.code,
            ...(result.status === 'ok' && result.replanned
              ? { replanned: true }
              : {}),
            ...(result.status === 'failed' ? failureAttributes(result) : {}),
          },
        },
      })

      if (result.status === 'failed') {
        throw docsFailure(result)
      }

      return {
        references: [referenceOf(result.target)],
        edited: true,
        mode: 'suggestions',
        suggestions: result.suggestions,
        link: buildDriveFileLink(result.target.driveFileId),
        message: `Added ${result.suggestions} suggested change`
          + `${result.suggestions === 1 ? '' : 's'} to the Google Doc. `
          + options.reviewNote,
      } satisfies GoogleToolOutput
    }),
  })) as ToolSet[string]

  const editTool = buildSuggestTool({
    toolName: GOOGLE_DOCS_EDIT_TOOL_NAME,
    description: EDIT_DESCRIPTION,
    access: 'own',
    reviewNote: 'Nothing was overwritten: the user accepts or rejects each '
      + 'suggestion in Google Docs.',
  })
  const suggestSharedTool = buildSuggestTool({
    toolName: GOOGLE_DOCS_SUGGEST_SHARED_TOOL_NAME,
    description: SUGGEST_SHARED_DESCRIPTION,
    access: 'shared',
    reviewNote: 'Nothing was overwritten: the owner or an editor accepts or '
      + 'rejects each suggestion in Google Docs. Other people with comment '
      + 'or edit access already see them.',
  })

  const replaceTool = withFollowUpTurn(tool({
    description: REPLACE_DESCRIPTION,
    inputSchema: replaceInputSchema,
    toModelOutput,
    execute: callInput => serialized(async () => {
      consumeCall()

      const content = validateDocsReplaceContent(callInput.content)

      if (!content.ok) {
        throw invalidInputFailure(content.message)
      }

      const result = await replaceGoogleDocContent({
        db,
        kv,
        userId,
        organizationId,
        fileId: callInput.fileId,
        content: content.value,
        logger,
        token: clients.tokenOf(GOOGLE_DOCS_REPLACE_TOOL_NAME),
        onWrite,
      })

      logger.set({
        attributes: {
          googleDocsEdit: {
            replace: 1,
            outcome: result.status === 'ok' ? 'ok' : result.code,
            ...(result.status === 'failed' ? failureAttributes(result) : {}),
          },
        },
      })

      if (result.status === 'failed') {
        throw docsFailure(result)
      }

      return {
        references: [referenceOf(result.target)],
        replaced: true,
        link: buildDriveFileLink(result.target.driveFileId),
        message: 'The content of the Google Doc was replaced. The old '
          + 'content is in its version history in Google Docs.',
      } satisfies GoogleToolOutput
    }),
  })) as ToolSet[string]

  const describeTarget = async (callInput: unknown) => {
    const fileId = asFileId(callInput)

    return fileId
      ? await readPickedEditTarget(db, userId, organizationId, fileId)
      : null
  }

  const buildSuggestEntry = (options: {
    toolName: string
    definitionHash: string
    summary: string
    nameSuffix: string
  }) => ({
    ...buildGoogleApprovalEntry({
      toolName: options.toolName,
      kind: 'write',
      definitionHash: options.definitionHash,
      summary: options.summary,
      googleClient: clients.clientOf(options.toolName),
      toolApprovalsActive: true,
    }),
    describe: async (callInput: unknown) => {
      const target = await describeTarget(callInput)
      const count = countChanges(callInput)

      return target
        ? `Suggest ${count} change${count === 1 ? '' : 's'} in `
        + `${quoteText(sanitizeDriveFileName(target.name))}`
        + options.nameSuffix
        : null
    },
  })
  const editEntry = buildSuggestEntry({
    toolName: GOOGLE_DOCS_EDIT_TOOL_NAME,
    definitionHash: hashes.edit,
    summary: 'Suggest changes in a Google Doc',
    nameSuffix: ' in Google Docs',
  })
  const suggestSharedEntry = buildSuggestEntry({
    toolName: GOOGLE_DOCS_SUGGEST_SHARED_TOOL_NAME,
    definitionHash: hashes.suggestShared,
    summary: 'Suggest changes in a shared Google Doc',
    nameSuffix: ', a shared Google Doc',
  })
  const replaceEntry = {
    ...buildGoogleApprovalEntry({
      toolName: GOOGLE_DOCS_REPLACE_TOOL_NAME,
      kind: 'write',
      definitionHash: hashes.replace,
      summary: 'Replace the whole content of a Google Doc',
      googleClient: clients.clientOf(GOOGLE_DOCS_REPLACE_TOOL_NAME),
      toolApprovalsActive: true,
    }),
    describe: async (callInput: unknown) => {
      const target = await describeTarget(callInput)

      return target
        ? 'Replace the whole content of '
        + `${quoteText(sanitizeDriveFileName(target.name))} in Google Docs`
        : null
    },
  }

  return {
    tools: {
      [GOOGLE_DOCS_EDIT_TOOL_NAME]: editTool,
      [GOOGLE_DOCS_SUGGEST_SHARED_TOOL_NAME]: suggestSharedTool,
      [GOOGLE_DOCS_REPLACE_TOOL_NAME]: replaceTool,
    },
    entries: new Map([
      [GOOGLE_DOCS_EDIT_TOOL_NAME, editEntry],
      [GOOGLE_DOCS_SUGGEST_SHARED_TOOL_NAME, suggestSharedEntry],
      [GOOGLE_DOCS_REPLACE_TOOL_NAME, replaceEntry],
    ]),
  }
}
