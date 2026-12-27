import type { GoogleDocsChange } from '#shared/utils/google-docs-edit'
import { planDocsEdit } from '~~/server/utils/google/docs-edit-plan'
import type { DocsBatchRequest } from '~~/server/utils/google/docs-edit-plan'
import { GOOGLE_DOCS_EDIT_FAILURE_MESSAGES } from '~~/server/utils/google/docs-edit-messages'
import type { GoogleDocsEditFailureCode } from '~~/server/utils/google/docs-edit-messages'
import {
  beforeEditWrite,
  checkEditTarget,
  checkSuggestTarget,
  classifyEditFailure,
  googleEditFetchOptions,
  readEditAccessToken,
  readPickedEditTarget,
  runEditWrite,
} from '~~/server/utils/google/edit-target'
import type {
  GoogleAnswerFailure,
  GoogleEditCallInput,
  GoogleEditTarget,
} from '~~/server/utils/google/edit-target'
import {
  GOOGLE_RESPONSE_TOO_LARGE_MESSAGE,
  googleFetchJson,
} from '~~/server/utils/google/http'

const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files'
const DOCS_DOCUMENTS_URL = 'https://docs.googleapis.com/v1/documents'
const GOOGLE_DOC_MIME_TYPE = 'application/vnd.google-apps.document'

export const GOOGLE_DOCS_DOCUMENT_MAX_BYTES = 2 * 1024 * 1024

const SUGGESTIONS_NOT_SAVED_STATE = 'ALL_FAILED_UNKNOWN_REASON'
const REVISION_MISMATCH_TEXT = 'does not match the latest revision'

/**
 * Where a Docs call stopped: `write` is the batch or upload that changes
 * the document, every other step comes before any change.
 */
export type GoogleDocsEditStep
  = | 'target'
    | 'token'
    | 'drive_check'
    | 'docs_read'
    | 'plan'
    | 'write'

export interface GoogleDocsFailure {
  status: 'failed'
  code: GoogleDocsEditFailureCode
  message: string
  step: GoogleDocsEditStep
  changeIndex?: number
  httpStatus?: number
  reason?: string
}

interface DocsAnswerFailure extends Omit<GoogleAnswerFailure, 'code'> {
  code: GoogleDocsEditFailureCode | 'wrong_type'
}

export type GoogleDocsEditResult
  = | {
    status: 'ok'
    target: GoogleEditTarget
    suggestions: number
    replanned: boolean
  }
  | GoogleDocsFailure

export type GoogleDocsReplaceResult
  = | { status: 'ok', target: GoogleEditTarget }
    | GoogleDocsFailure

function failed(
  step: GoogleDocsEditStep,
  failure: DocsAnswerFailure | DocsAnswerFailure['code'],
  changeIndex?: number,
): GoogleDocsFailure {
  const answer: DocsAnswerFailure
    = typeof failure === 'string' ? { code: failure } : failure
  const detail = {
    ...answer,
    code: answer.code === 'wrong_type' ? 'not_google_doc' : answer.code,
  } as const
  const prefix = changeIndex === undefined ? '' : `Change ${changeIndex + 1}: `

  return {
    status: 'failed',
    code: detail.code,
    message: `${prefix}${GOOGLE_DOCS_EDIT_FAILURE_MESSAGES[detail.code]}`,
    step,
    ...(changeIndex === undefined ? {} : { changeIndex }),
    ...(detail.httpStatus === undefined
      ? {}
      : { httpStatus: detail.httpStatus }),
    ...(detail.reason ? { reason: detail.reason } : {}),
  }
}

interface DocsDocument {
  document: Record<string, unknown>
  revisionId: string | null
}

async function readDocsDocument(
  input: GoogleEditCallInput,
  target: GoogleEditTarget,
  accessToken: string,
  needsRevision: boolean,
): Promise<
  | { ok: true, value: DocsDocument }
  | { ok: false, failure: DocsAnswerFailure }
> {
  const url = `${DOCS_DOCUMENTS_URL}/${target.driveFileId}`
    + '?includeTabsContent=true&suggestionsViewMode=SUGGESTIONS_INLINE'

  let response: Awaited<ReturnType<typeof googleFetchJson>>

  try {
    response = await googleFetchJson(
      url,
      { method: 'GET', headers: { authorization: `Bearer ${accessToken}` } },
      googleEditFetchOptions(input, GOOGLE_DOCS_DOCUMENT_MAX_BYTES),
    )
  } catch (exception) {
    const message = exception instanceof Error ? exception.message : ''

    if (message === GOOGLE_RESPONSE_TOO_LARGE_MESSAGE) {
      return { ok: false, failure: { code: 'too_large' } }
    }

    throw exception
  }

  if (!response.ok || !response.body) {
    return {
      ok: false,
      failure: classifyEditFailure(response.status, response.body, input.token),
    }
  }

  const revisionId = response.body.revisionId

  if (typeof revisionId === 'string' && revisionId) {
    return { ok: true, value: { document: response.body, revisionId } }
  }

  return needsRevision
    ? { ok: false, failure: { code: 'unreadable' } }
    : { ok: true, value: { document: response.body, revisionId: null } }
}

function isRevisionMismatch(
  status: number,
  body: Record<string, unknown> | null,
): boolean {
  if (status !== 400) {
    return false
  }

  const error = body?.error as { status?: unknown, message?: unknown } | null

  return error?.status === 'FAILED_PRECONDITION'
    || (
      typeof error?.message === 'string'
      && error.message.includes(REVISION_MISMATCH_TEXT)
    )
}

async function sendBatchUpdate(
  input: GoogleEditCallInput,
  target: GoogleEditTarget,
  accessToken: string,
  requests: DocsBatchRequest[],
  revisionId: string | null,
): Promise<'ok' | 'revision_moved' | GoogleAnswerFailure> {
  const body = JSON.stringify({
    requests,
    writeControl: {
      ...(revisionId === null ? {} : { requiredRevisionId: revisionId }),
      writeMode: 'SUGGEST',
    },
  })
  const response = await googleFetchJson(
    `${DOCS_DOCUMENTS_URL}/${target.driveFileId}:batchUpdate`,
    {
      method: 'POST',
      headers: { authorization: `Bearer ${accessToken}` },
      rawBody: {
        contentType: 'application/json',
        data: new TextEncoder().encode(body),
      },
    },
    googleEditFetchOptions(input),
  )

  if (response.ok) {
    return response.body?.commentUpdateState === SUGGESTIONS_NOT_SAVED_STATE
      ? { code: 'failed' }
      : 'ok'
  }

  if (isRevisionMismatch(response.status, response.body)) {
    return 'revision_moved'
  }

  return classifyEditFailure(response.status, response.body, input.token)
}

export type GoogleDocsSuggestAccess = 'own' | 'shared'

async function checkDocAccess(
  input: GoogleEditCallInput,
  target: GoogleEditTarget,
  accessToken: string,
  access: GoogleDocsSuggestAccess = 'own',
): ReturnType<typeof checkSuggestTarget> {
  if (access === 'shared') {
    return await checkSuggestTarget(
      input,
      target,
      accessToken,
      GOOGLE_DOC_MIME_TYPE,
    )
  }

  const refusal = await checkEditTarget(
    input,
    target,
    accessToken,
    GOOGLE_DOC_MIME_TYPE,
  )

  return refusal === null ? { ok: true, canEdit: true } : { ok: false, refusal }
}

/**
 * Applies text-based changes to a picked Google Doc as suggestions
 * (`writeMode: SUGGEST`), so nothing in the document is overwritten: the
 * owner accepts or rejects each suggestion in Google Docs. The live Drive
 * check runs first, then the document is read and planned, and the batch
 * is sent with the read's `requiredRevisionId`. When someone changed the
 * document in between, it is read and planned once more; a second move
 * refuses with `changed`. The batch is atomic: a refusal changes nothing.
 * Google can answer 200 and still say that it saved no suggestion; then it
 * may have changed the text, so the result is an unconfirmed write.
 *
 * `access` decides which Docs pass the Drive check. `own` takes only a Doc
 * the user owns and has not shared. `shared` takes any Doc the user may edit
 * or comment on. Google gives a commenter no revision id, so that one write
 * goes without the revision guard, right after the read.
 */
export async function editGoogleDoc(
  input: GoogleEditCallInput & {
    changes: readonly GoogleDocsChange[]
    access?: GoogleDocsSuggestAccess
  },
): Promise<GoogleDocsEditResult> {
  const target = await readPickedEditTarget(
    input.db,
    input.userId,
    input.organizationId,
    input.fileId,
  )

  if (!target) {
    return failed('target', 'not_found')
  }

  const token = await readEditAccessToken(input)

  if (!token.ok) {
    return failed('token', token.code)
  }

  const check = await beforeEditWrite(input, () => {
    return checkDocAccess(input, target, token.accessToken, input.access)
  })

  if ('code' in check) {
    return failed('drive_check', check)
  }

  if (!check.ok) {
    return failed('drive_check', check.refusal)
  }

  for (const attempt of [0, 1]) {
    const read = await beforeEditWrite(input, () => {
      return readDocsDocument(
        input,
        target,
        token.accessToken,
        check.canEdit,
      )
    })

    if ('code' in read) {
      return failed('docs_read', read)
    }

    if (!read.ok) {
      return failed('docs_read', read.failure)
    }

    const plan = planDocsEdit(read.value.document, input.changes)

    if (!plan.ok) {
      return failed(
        'plan',
        plan.code === 'not_found' ? 'not_found_text' : plan.code,
        plan.changeIndex ?? undefined,
      )
    }

    const sent = await runEditWrite(input, target, () => {
      return sendBatchUpdate(
        input,
        target,
        token.accessToken,
        plan.requests,
        read.value.revisionId,
      )
    })

    if (sent === 'ok') {
      return {
        status: 'ok',
        target,
        suggestions: plan.matches.reduce((sum, count) => sum + count, 0),
        replanned: attempt > 0,
      }
    }

    if (sent !== 'revision_moved') {
      return failed('write', sent)
    }
  }

  return failed('write', 'changed')
}

type MarkdownLineKind
  = | 'blank'
    | 'fence'
    | 'heading'
    | 'list'
    | 'indented'
    | 'table'
    | 'text'

const FENCE_LINE = /^\s{0,3}(`{3,}|~{3,})/
const TABLE_DELIMITER_LINE
  = /^\s{0,3}\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)+\|?\s*$/
const HEADING_LINE = /^\s{0,3}#{1,6}(?:\s|$)/
const LIST_LINE = /^\s{0,3}(?:[-*+]|\d{1,9}[.)])\s/
const INDENTED_LINE = /^(?: {2,}|\t)\S/
const TABLE_LINE = /^\s{0,3}\|/

function markdownLineKind(line: string): MarkdownLineKind {
  if (line.trim().length === 0) {
    return 'blank'
  }

  if (FENCE_LINE.test(line)) {
    return 'fence'
  }

  if (HEADING_LINE.test(line)) {
    return 'heading'
  }

  if (LIST_LINE.test(line)) {
    return 'list'
  }

  if (INDENTED_LINE.test(line)) {
    return 'indented'
  }

  return TABLE_LINE.test(line) ? 'table' : 'text'
}

function needsBlankLine(
  previous: MarkdownLineKind,
  current: MarkdownLineKind,
  inList: boolean,
): boolean {
  if (previous === 'blank' || current === 'blank') {
    return false
  }

  if (previous === 'heading' || current === 'heading') {
    return true
  }

  if ((previous === 'table') !== (current === 'table')) {
    return true
  }

  return inList && (current === 'text' || current === 'fence')
}

/**
 * Puts a blank line between Markdown blocks that the model wrote on
 * adjacent lines, outside fenced code: around headings and tables, and
 * after a list before a paragraph. Drive's Markdown converter otherwise
 * merges a following paragraph or table into the last list item (lazy
 * continuation, BES-586). Nothing else in the text changes.
 */
function fenceMarkerOf(line: string): string | null {
  return FENCE_LINE.exec(line)?.[1] ?? null
}

function closesFence(line: string, opening: string): boolean {
  const marker = fenceMarkerOf(line)

  return !!marker
    && marker[0] === opening[0]
    && marker.length >= opening.length
    && line.trim() === marker
}

/**
 * A line's kind with the next line in view: a header row without a
 * leading `|` is a table row when a delimiter row follows it, and a row
 * after a table row that holds a `|` stays in the table.
 */
function blockLineKind(
  line: string,
  next: string | undefined,
  previous: MarkdownLineKind,
): MarkdownLineKind {
  const kind = markdownLineKind(line)

  if (kind !== 'text' || !line.includes('|')) {
    return kind
  }

  const isTableRow = previous === 'table'
    || TABLE_DELIMITER_LINE.test(line)
    || (next !== undefined && TABLE_DELIMITER_LINE.test(next))

  return isTableRow ? 'table' : kind
}

export function separateMarkdownBlocks(content: string): string {
  const output: string[] = []
  const lines = content.split('\n')
  let previous: MarkdownLineKind = 'blank'
  let inList = false
  let fence: string | null = null

  for (const [index, line] of lines.entries()) {
    if (fence) {
      output.push(line)

      if (closesFence(line, fence)) {
        fence = null
        previous = 'fence'
      }

      continue
    }

    const kind = blockLineKind(line, lines[index + 1], previous)

    if (needsBlankLine(previous, kind, inList)) {
      output.push('')
      inList = false
    }

    output.push(line)

    if (kind === 'fence') {
      fence = fenceMarkerOf(line)
      inList = false
    } else if (kind === 'list') {
      inList = true
    } else if (kind !== 'indented' && kind !== 'blank') {
      inList = false
    }

    previous = kind
  }

  return output.join('\n')
}

/**
 * Replaces the whole content of a picked Google Doc with Markdown through
 * Drive `files.update` (media upload; Drive converts it into the existing
 * Doc). This is the fallback after a targeted edit cannot express a change:
 * comments lose their anchors, suggestions and smart chips are lost, and
 * the old content stays only in the document's version history. The same
 * live Drive check runs first.
 */
export async function replaceGoogleDocContent(
  input: GoogleEditCallInput & { content: string },
): Promise<GoogleDocsReplaceResult> {
  const target = await readPickedEditTarget(
    input.db,
    input.userId,
    input.organizationId,
    input.fileId,
  )

  if (!target) {
    return failed('target', 'not_found')
  }

  const token = await readEditAccessToken(input)

  if (!token.ok) {
    return failed('token', token.code)
  }

  const refusal = await beforeEditWrite(input, () => {
    return checkEditTarget(
      input,
      target,
      token.accessToken,
      GOOGLE_DOC_MIME_TYPE,
    )
  })

  if (refusal) {
    return failed('drive_check', refusal)
  }

  const response = await runEditWrite(input, target, () => {
    return googleFetchJson(
      `${DRIVE_UPLOAD_URL}/${target.driveFileId}?uploadType=media`
      + '&supportsAllDrives=true&fields=id',
      {
        method: 'PATCH',
        headers: { authorization: `Bearer ${token.accessToken}` },
        rawBody: {
          contentType: 'text/markdown; charset=utf-8',
          data: new TextEncoder().encode(
            separateMarkdownBlocks(input.content),
          ),
        },
      },
      googleEditFetchOptions(input),
    )
  })

  if (!response.ok) {
    return failed('write', classifyEditFailure(response.status, response.body, input.token))
  }

  return { status: 'ok', target }
}
