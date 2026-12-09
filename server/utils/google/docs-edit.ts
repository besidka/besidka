import type { KVNamespace } from '@cloudflare/workers-types'
import { and, eq } from 'drizzle-orm'
import { GOOGLE_DRIVE_FILE_ID_SHAPE } from '#shared/utils/google-drive-tools'
import { isDriveFileId } from '#shared/utils/google-drive'
import type { GoogleDocsChange } from '#shared/utils/google-docs-edit'
import * as schema from '~~/server/db/schema'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { readReason } from '~~/server/utils/google/drive'
import { isDecodableBesidkaId } from '~~/server/utils/google/drive-save'
import { planDocsEdit } from '~~/server/utils/google/docs-edit-plan'
import type {
  DocsBatchRequest,
  DocsPlanFailureCode,
} from '~~/server/utils/google/docs-edit-plan'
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

export type GoogleDocsEditFailureCode
  = | 'not_found'
    | 'not_google_doc'
    | 'not_own_unshared'
    | 'no_edit_access'
    | 'not_connected'
    | 'reauthorize'
    | 'too_large'
    | 'changed'
    | 'rate_limited'
    | 'failed'
    | 'not_found_text'
    | Exclude<DocsPlanFailureCode, 'not_found'>

export const GOOGLE_DOCS_EDIT_FAILURE_MESSAGES: Readonly<
  Record<GoogleDocsEditFailureCode, string>
> = {
  not_found: 'That file id is not a Google Doc the user picked from Google '
    + 'Drive. Pass the file_id from google__drive_list_picked.',
  not_google_doc: 'Only a Google Doc can be edited in place. For any other '
    + 'file, make a corrected copy and save it with google__drive_save_file.',
  not_own_unshared: 'Besidka edits only Google Docs the user owns that are '
    + 'not shared with anyone and not on a shared drive. Tell the user, and '
    + 'offer a corrected copy saved with google__drive_save_file instead.',
  no_edit_access: 'The user cannot edit this Google Doc, so it cannot be '
    + 'changed. Offer a corrected copy instead.',
  not_connected: 'Google Drive is not connected. Ask the user to connect it '
    + 'on the API Keys page, Google tab.',
  reauthorize: 'Google access has expired. Ask the user to reconnect Google '
    + 'Drive on the API Keys page, Google tab.',
  too_large: 'This document is too large to edit in place. Offer a '
    + 'corrected copy instead.',
  changed: 'The document kept changing while Besidka was editing it, so '
    + 'nothing was changed. Read it again and try once more.',
  rate_limited: 'Google is limiting requests right now. Nothing was '
    + 'changed. Try again in a minute.',
  failed: 'Google Docs could not apply the change. Nothing was changed.',
  not_found_text: 'A quoted text was not found in the document. Quote the '
    + 'text exactly as it is now, inside one paragraph. Text inside a '
    + 'pending suggestion, a smart chip or an image cannot be matched.',
  ambiguous: 'A quoted text appears more than once. Quote a longer part '
    + 'that appears only once, or set all to true for a replace.',
  too_many_matches: 'A replace with all matches too many places. Narrow the '
    + 'quoted text.',
  overlap: 'Two changes touch the same text. Merge them into one change.',
  unreadable: 'The document could not be read in a form Besidka can edit. '
    + 'Nothing was changed.',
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
  | {
    status: 'failed'
    code: GoogleDocsEditFailureCode
    message: string
    changeIndex?: number
  }

export type GoogleDocsReplaceResult
  = | { status: 'ok', target: GoogleDocsTarget }
    | {
      status: 'failed'
      code: GoogleDocsEditFailureCode
      message: string
    }

function failed(
  code: GoogleDocsEditFailureCode,
  changeIndex?: number,
): Extract<GoogleDocsEditResult, { status: 'failed' }> {
  const prefix = changeIndex === undefined ? '' : `Change ${changeIndex + 1}: `

  return {
    status: 'failed',
    code,
    message: `${prefix}${GOOGLE_DOCS_EDIT_FAILURE_MESSAGES[code]}`,
    ...(changeIndex === undefined ? {} : { changeIndex }),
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

/**
 * The picked Google copy a Docs tool names, by its Besidka file id. The
 * Drive id always comes from this user's `files` row, never from the model.
 */
export async function readPickedDocsTarget(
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

function classifyFailure(
  status: number,
  reason: string | null,
): GoogleDocsEditFailureCode {
  if (status === 401) {
    return 'reauthorize'
  }

  if (status === 404) {
    return 'not_found'
  }

  if (
    status === 429
    || reason === 'rateLimitExceeded'
    || reason === 'userRateLimitExceeded'
  ) {
    return 'rate_limited'
  }

  if (status === 403) {
    return 'no_edit_access'
  }

  return 'failed'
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
): Promise<GoogleDocsEditFailureCode | null> {
  const url = `${DRIVE_FILES_URL}/${target.driveFileId}`
    + `?supportsAllDrives=true&fields=${encodeURIComponent(TARGET_FIELDS)}`
  const response = await googleFetchJson(
    url,
    { method: 'GET', headers: { authorization: `Bearer ${accessToken}` } },
    fetchOptions(input),
  )

  if (!response.ok || !response.body) {
    return classifyFailure(response.status, readReason(response.body))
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
  | { ok: false, code: GoogleDocsEditFailureCode }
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
      return { ok: false, code: 'too_large' }
    }

    throw exception
  }

  if (!response.ok || !response.body) {
    return {
      ok: false,
      code: classifyFailure(response.status, readReason(response.body)),
    }
  }

  const revisionId = response.body.revisionId

  if (typeof revisionId !== 'string' || !revisionId) {
    return { ok: false, code: 'unreadable' }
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

async function sendBatchUpdate(
  input: GoogleDocsCallInput,
  target: GoogleDocsTarget,
  accessToken: string,
  requests: DocsBatchRequest[],
  revisionId: string,
): Promise<'ok' | 'revision_moved' | GoogleDocsEditFailureCode> {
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

  input.logger.set({
    attributes: {
      googleDocsEdit: {
        batchStatus: response.status,
        batchReason: readReason(response.body),
      },
    },
  })

  return classifyFailure(response.status, readReason(response.body))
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
    return failed('not_found')
  }

  const token = await readAccessToken(input)

  if (!token.ok) {
    return failed(token.code)
  }

  const refusal = await checkDocsTarget(input, target, token.accessToken)

  if (refusal) {
    return failed(refusal)
  }

  for (const attempt of [0, 1]) {
    const read = await readDocsDocument(input, target, token.accessToken)

    if (!read.ok) {
      return failed(read.code)
    }

    const plan = planDocsEdit(read.value.document, input.changes)

    if (!plan.ok) {
      return failed(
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
      return failed(sent)
    }
  }

  return failed('changed')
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
    return failed('not_found')
  }

  const token = await readAccessToken(input)

  if (!token.ok) {
    return failed(token.code)
  }

  const refusal = await checkDocsTarget(input, target, token.accessToken)

  if (refusal) {
    return failed(refusal)
  }

  const response = await googleFetchJson(
    `${DRIVE_UPLOAD_URL}/${target.driveFileId}?uploadType=media`
    + '&supportsAllDrives=true&fields=id',
    {
      method: 'PATCH',
      headers: { authorization: `Bearer ${token.accessToken}` },
      rawBody: {
        contentType: 'text/markdown; charset=utf-8',
        data: new TextEncoder().encode(input.content),
      },
    },
    fetchOptions(input),
  )

  if (!response.ok) {
    const reason = readReason(response.body)

    input.logger.set({
      attributes: {
        googleDocsEdit: {
          replaceStatus: response.status,
          replaceReason: reason,
        },
      },
    })

    return failed(classifyFailure(response.status, reason))
  }

  return { status: 'ok', target }
}
