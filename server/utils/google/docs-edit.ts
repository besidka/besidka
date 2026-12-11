import type { KVNamespace } from '@cloudflare/workers-types'
import { and, desc, eq } from 'drizzle-orm'
import { GOOGLE_DRIVE_FILE_ID_SHAPE } from '#shared/utils/google-drive-tools'
import { isDriveFileId } from '#shared/utils/google-drive'
import type { GoogleDocsChange } from '#shared/utils/google-docs-edit'
import * as schema from '~~/server/db/schema'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { readReason } from '~~/server/utils/google/drive'
import { isDecodableBesidkaId } from '~~/server/utils/google/drive-save'
import { planDocsEdit } from '~~/server/utils/google/docs-edit-plan'
import type { DocsBatchRequest } from '~~/server/utils/google/docs-edit-plan'
import { GOOGLE_DOCS_EDIT_FAILURE_MESSAGES } from '~~/server/utils/google/docs-edit-messages'
import type { GoogleDocsEditFailureCode } from '~~/server/utils/google/docs-edit-messages'
import {
  GOOGLE_RESPONSE_TOO_LARGE_MESSAGE,
  googleFetchJson,
} from '~~/server/utils/google/http'
import type {
  GoogleFetchImplementation,
  GoogleFetchOptions,
} from '~~/server/utils/google/http'
import {
  GOOGLE_DRIVE_PICKED_TOKEN,
  getGoogleAccessToken,
} from '~~/server/utils/google/tokens'
import type { GoogleTokenSpec } from '~~/server/utils/google/tokens'

type DbClient = ReturnType<typeof useDb>

const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files'
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files'
const DOCS_DOCUMENTS_URL = 'https://docs.googleapis.com/v1/documents'
const GOOGLE_DOC_MIME_TYPE = 'application/vnd.google-apps.document'
const TARGET_FIELDS = 'id,name,mimeType,ownedByMe,shared,driveId,trashed,'
  + 'capabilities/canEdit'

export const GOOGLE_DOCS_DOCUMENT_MAX_BYTES = 2 * 1024 * 1024

const GATE_REFUSED_STATUS = 404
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

interface GoogleAnswerFailure {
  code: GoogleDocsEditFailureCode
  httpStatus?: number
  reason?: string
}

export interface GoogleDocsTarget {
  fileId: string
  driveFileId: string
  name: string
}

export interface GoogleDocsCallInput {
  db: DbClient
  kv: KVNamespace
  userId: number
  fileId: string
  logger: LoggerLike
  token?: GoogleTokenSpec
  fetchImpl?: GoogleFetchImplementation
}

export type GoogleDocsEditResult
  = | {
    status: 'ok'
    target: GoogleDocsTarget
    suggestions: number
    replanned: boolean
  }
  | GoogleDocsFailure

export type GoogleDocsReplaceResult
  = | { status: 'ok', target: GoogleDocsTarget }
    | GoogleDocsFailure

function failed(
  step: GoogleDocsEditStep,
  failure: GoogleAnswerFailure | GoogleDocsEditFailureCode,
  changeIndex?: number,
): GoogleDocsFailure {
  const detail = typeof failure === 'string' ? { code: failure } : failure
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

function fetchOptions(
  input: GoogleDocsCallInput,
  maxResponseBytes?: number,
): GoogleFetchOptions {
  return {
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
    ...(maxResponseBytes ? { maxResponseBytes } : {}),
  }
}

async function readPickedByBesidkaId(
  db: DbClient,
  userId: number,
  fileId: string,
): Promise<GoogleDocsTarget | null> {
  const isSafeId = GOOGLE_DRIVE_FILE_ID_SHAPE.test(fileId)
    && isDecodableBesidkaId(fileId)

  if (!isSafeId) {
    return null
  }

  const [row] = await db
    .select({
      name: schema.files.name,
      externalId: schema.files.externalId,
    })
    .from(schema.files)
    .where(and(
      eq(schema.files.id, fileId),
      eq(schema.files.userId, userId),
      eq(schema.files.externalSource, 'google'),
    ))
    .limit(1)

  if (!row || !isDriveFileId(row.externalId)) {
    return null
  }

  return { fileId, driveFileId: row.externalId, name: row.name }
}

async function readPickedByDriveId(
  db: DbClient,
  userId: number,
  driveFileId: string,
): Promise<GoogleDocsTarget | null> {
  if (!isDriveFileId(driveFileId)) {
    return null
  }

  const rows = await db
    .select({
      id: schema.files.id,
      name: schema.files.name,
    })
    .from(schema.files)
    .where(and(
      eq(schema.files.userId, userId),
      eq(schema.files.externalSource, 'google'),
      eq(schema.files.externalId, driveFileId),
    ))
    .orderBy(desc(schema.files.createdAt))
    .limit(1)
  const [row] = rows

  if (!row) {
    return null
  }

  return { fileId: String(row.id), driveFileId, name: row.name }
}

/**
 * The picked Google copy a Docs tool names. The model should pass the
 * Besidka file id, but models often pass the Google Drive id they saw in a
 * link, so a Drive id is accepted when one of this user's picked Google
 * rows holds it. A read or a refresh adds another copy of the same Drive
 * file, so the newest row is used. Either way the Drive id that is called
 * comes from the user's `files` row, never from the model alone.
 */
export async function readPickedDocsTarget(
  db: DbClient,
  userId: number,
  fileId: string,
): Promise<GoogleDocsTarget | null> {
  return await readPickedByBesidkaId(db, userId, fileId)
    ?? await readPickedByDriveId(db, userId, fileId)
}

async function readAccessToken(
  input: GoogleDocsCallInput,
): Promise<
  | { ok: true, accessToken: string }
  | { ok: false, code: GoogleDocsEditFailureCode }
> {
  const spec = input.token ?? GOOGLE_DRIVE_PICKED_TOKEN

  try {
    const token = await getGoogleAccessToken({
      ...spec,
      userId: input.userId,
    }, { db: input.db, kv: input.kv, logger: input.logger })

    if (token.status === 'ok') {
      return { ok: true, accessToken: token.accessToken }
    }

    return {
      ok: false,
      code: token.status === 'not_connected' ? 'not_connected' : 'reauthorize',
    }
  } catch (exception) {
    input.logger.set({
      attributes: {
        googleDocsEdit: { tokenError: 'failed', ...exceptionSummary(exception) },
      },
    })

    const status = (exception as { status?: unknown }).status

    return {
      ok: false,
      code: spec.clientMode === 'byo' && status === GATE_REFUSED_STATUS
        ? 'reauthorize'
        : 'failed',
    }
  }
}

const API_DISABLED_REASONS: ReadonlySet<string> = new Set([
  'accessNotConfigured',
  'SERVICE_DISABLED',
])

const RATE_LIMIT_REASONS: ReadonlySet<string> = new Set([
  'rateLimitExceeded',
  'userRateLimitExceeded',
  'RATE_LIMIT_EXCEEDED',
  'dailyLimitExceeded',
  'quotaExceeded',
  'RESOURCE_EXHAUSTED',
])

/**
 * Google's machine reason for an error answer. Drive puts it in
 * `error.errors[0].reason`; the Docs API answers in the newer form, with
 * `google.rpc.ErrorInfo` in `error.details[].reason` (`SERVICE_DISABLED`
 * when the API is off for the Cloud project) and the canonical code in
 * `error.status`. Google's message text is never read.
 */
export function readGoogleErrorReason(
  body: Record<string, unknown> | null,
): string | null {
  const error = body?.error

  if (typeof error !== 'object' || error === null) {
    return null
  }

  const details = (error as { details?: unknown }).details

  if (Array.isArray(details)) {
    for (const detail of details) {
      const reason = (detail as { reason?: unknown } | null)?.reason

      if (typeof reason === 'string' && reason) {
        return reason
      }
    }
  }

  const legacyReason = readReason(body)

  if (legacyReason) {
    return legacyReason
  }

  const status = (error as { status?: unknown }).status

  return typeof status === 'string' && status ? status : null
}

function classifyFailure(
  status: number,
  body: Record<string, unknown> | null,
): GoogleAnswerFailure {
  const reason = readGoogleErrorReason(body)
  const detail = {
    httpStatus: status,
    ...(reason ? { reason } : {}),
  }

  if (status === 401) {
    return { code: 'reauthorize', ...detail }
  }

  if (status === 404) {
    return { code: 'not_found', ...detail }
  }

  if (status === 429 || (reason !== null && RATE_LIMIT_REASONS.has(reason))) {
    return { code: 'rate_limited', ...detail }
  }

  if (status === 403 && reason !== null && API_DISABLED_REASONS.has(reason)) {
    return { code: 'api_disabled', ...detail }
  }

  if (status === 403) {
    return { code: 'google_refused', ...detail }
  }

  return { code: 'failed', ...detail }
}

/**
 * The live Drive check before every write: a Google Doc the user owns, not
 * shared with anyone, outside any shared drive, not trashed and editable.
 * Every unstated value counts as not allowed: only an explicit
 * `shared: false` and `ownedByMe: true` pass.
 */
async function checkDocsTarget(
  input: GoogleDocsCallInput,
  target: GoogleDocsTarget,
  accessToken: string,
): Promise<GoogleAnswerFailure | GoogleDocsEditFailureCode | null> {
  const url = `${DRIVE_FILES_URL}/${target.driveFileId}`
    + `?supportsAllDrives=true&fields=${encodeURIComponent(TARGET_FIELDS)}`
  const response = await googleFetchJson(
    url,
    { method: 'GET', headers: { authorization: `Bearer ${accessToken}` } },
    fetchOptions(input),
  )

  if (!response.ok || !response.body) {
    return classifyFailure(response.status, response.body)
  }

  const body = response.body
  const capabilities = body.capabilities as { canEdit?: unknown } | undefined

  if (body.mimeType !== GOOGLE_DOC_MIME_TYPE) {
    return 'not_google_doc'
  }

  if (body.trashed === true) {
    return 'not_found'
  }

  const isOwnUnshared = body.ownedByMe === true
    && body.shared === false
    && (body.driveId === undefined || body.driveId === null)

  if (!isOwnUnshared) {
    return 'not_own_unshared'
  }

  return capabilities?.canEdit === true ? null : 'no_edit_access'
}

interface DocsDocument {
  document: Record<string, unknown>
  revisionId: string
}

async function readDocsDocument(
  input: GoogleDocsCallInput,
  target: GoogleDocsTarget,
  accessToken: string,
): Promise<
  | { ok: true, value: DocsDocument }
  | { ok: false, failure: GoogleAnswerFailure }
> {
  const url = `${DOCS_DOCUMENTS_URL}/${target.driveFileId}`
    + '?includeTabsContent=true&suggestionsViewMode=SUGGESTIONS_INLINE'

  let response: Awaited<ReturnType<typeof googleFetchJson>>

  try {
    response = await googleFetchJson(
      url,
      { method: 'GET', headers: { authorization: `Bearer ${accessToken}` } },
      fetchOptions(input, GOOGLE_DOCS_DOCUMENT_MAX_BYTES),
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
      failure: classifyFailure(response.status, response.body),
    }
  }

  const revisionId = response.body.revisionId

  if (typeof revisionId !== 'string' || !revisionId) {
    return { ok: false, failure: { code: 'unreadable' } }
  }

  return { ok: true, value: { document: response.body, revisionId } }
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

/**
 * Runs a step before any write. A timeout or network failure there changed
 * nothing, so it becomes the definite `unavailable` refusal instead of an
 * error that reads as a write that may or may not have happened.
 */
async function beforeWrite<T>(
  input: GoogleDocsCallInput,
  step: () => Promise<T>,
): Promise<T | GoogleAnswerFailure> {
  try {
    return await step()
  } catch (exception) {
    input.logger.set({
      attributes: {
        googleDocsEdit: { readError: true, ...exceptionSummary(exception) },
      },
    })

    return { code: 'unavailable' }
  }
}

async function sendBatchUpdate(
  input: GoogleDocsCallInput,
  target: GoogleDocsTarget,
  accessToken: string,
  requests: DocsBatchRequest[],
  revisionId: string,
): Promise<'ok' | 'revision_moved' | GoogleAnswerFailure> {
  const body = JSON.stringify({
    requests,
    writeControl: { requiredRevisionId: revisionId, writeMode: 'SUGGEST' },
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
    fetchOptions(input),
  )

  if (response.ok) {
    return 'ok'
  }

  if (isRevisionMismatch(response.status, response.body)) {
    return 'revision_moved'
  }

  return classifyFailure(response.status, response.body)
}

/**
 * Applies text-based changes to a picked Google Doc as suggestions
 * (`writeMode: SUGGEST`), so nothing in the document is overwritten: the
 * owner accepts or rejects each suggestion in Google Docs. The live Drive
 * check runs first, then the document is read and planned, and the batch
 * is sent with the read's `requiredRevisionId`. When someone changed the
 * document in between, it is read and planned once more; a second move
 * refuses with `changed`. The batch is atomic: a refusal changes nothing.
 */
export async function editGoogleDoc(
  input: GoogleDocsCallInput & { changes: readonly GoogleDocsChange[] },
): Promise<GoogleDocsEditResult> {
  const target = await readPickedDocsTarget(
    input.db,
    input.userId,
    input.fileId,
  )

  if (!target) {
    return failed('target', 'not_found')
  }

  const token = await readAccessToken(input)

  if (!token.ok) {
    return failed('token', token.code)
  }

  const refusal = await beforeWrite(input, () => {
    return checkDocsTarget(input, target, token.accessToken)
  })

  if (refusal) {
    return failed('drive_check', refusal)
  }

  for (const attempt of [0, 1]) {
    const read = await beforeWrite(input, () => {
      return readDocsDocument(input, target, token.accessToken)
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

    const sent = await sendBatchUpdate(
      input,
      target,
      token.accessToken,
      plan.requests,
      read.value.revisionId,
    )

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
  input: GoogleDocsCallInput & { content: string },
): Promise<GoogleDocsReplaceResult> {
  const target = await readPickedDocsTarget(
    input.db,
    input.userId,
    input.fileId,
  )

  if (!target) {
    return failed('target', 'not_found')
  }

  const token = await readAccessToken(input)

  if (!token.ok) {
    return failed('token', token.code)
  }

  const refusal = await beforeWrite(input, () => {
    return checkDocsTarget(input, target, token.accessToken)
  })

  if (refusal) {
    return failed('drive_check', refusal)
  }

  const response = await googleFetchJson(
    `${DRIVE_UPLOAD_URL}/${target.driveFileId}?uploadType=media`
    + '&supportsAllDrives=true&fields=id',
    {
      method: 'PATCH',
      headers: { authorization: `Bearer ${token.accessToken}` },
      rawBody: {
        contentType: 'text/markdown; charset=utf-8',
        data: new TextEncoder().encode(separateMarkdownBlocks(input.content)),
      },
    },
    fetchOptions(input),
  )

  if (!response.ok) {
    return failed('write', classifyFailure(response.status, response.body))
  }

  return { status: 'ok', target }
}
