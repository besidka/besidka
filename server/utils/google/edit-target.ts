import type { KVNamespace } from '@cloudflare/workers-types'
import { and, desc, eq } from 'drizzle-orm'
import { GOOGLE_DRIVE_FILE_ID_SHAPE } from '#shared/utils/google-drive-tools'
import { isDriveFileId } from '#shared/utils/google-drive'
import * as schema from '~~/server/db/schema'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { readReason } from '~~/server/utils/google/drive'
import { isDecodableBesidkaId } from '~~/server/utils/google/drive-save'
import { googleFetchJson } from '~~/server/utils/google/http'
import type {
  GoogleFetchImplementation,
  GoogleFetchOptions,
} from '~~/server/utils/google/http'
import {
  GOOGLE_DRIVE_PICKED_TOKEN,
  getGoogleAccessToken,
} from '~~/server/utils/google/tokens'
import type { GoogleTokenSpec } from '~~/server/utils/google/tokens'
import { isInReachableSpace, isInSpace } from '~~/server/utils/spaces/filters'
import type { SpaceId } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files'
const TARGET_FIELDS = 'id,name,mimeType,ownedByMe,shared,driveId,trashed,'
  + 'capabilities(canEdit,canComment)'
const GATE_REFUSED_STATUS = 404

/**
 * The failures every in-place edit of a picked Google file can meet before
 * or on its write, whatever the file type. `api_disabled_own` is
 * `api_disabled` when the user's own Google client made the call, because
 * then the user turns the API on, not Besidka.
 */
export type GoogleEditAccessCode
  = | 'not_found'
    | 'wrong_type'
    | 'not_own_unshared'
    | 'no_edit_access'
    | 'api_disabled'
    | 'api_disabled_own'
    | 'google_refused'
    | 'not_connected'
    | 'reauthorize'
    | 'rate_limited'
    | 'unavailable'
    | 'failed'

export interface GoogleAnswerFailure {
  code: GoogleEditAccessCode
  httpStatus?: number
  reason?: string
}

export interface GoogleEditTarget {
  fileId: string
  driveFileId: string
  name: string
}

export interface GoogleEditCallInput {
  db: DbClient
  kv: KVNamespace
  userId: number
  organizationId: SpaceId
  fileId: string
  logger: LoggerLike
  token?: GoogleTokenSpec
  fetchImpl?: GoogleFetchImplementation
  onWrite?: (driveFileId: string) => void
}

export function googleEditFetchOptions(
  input: GoogleEditCallInput,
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
  spaceId: SpaceId,
  fileId: string,
): Promise<GoogleEditTarget | null> {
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
      isInSpace(schema.files, spaceId),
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
  spaceId: SpaceId,
  driveFileId: string,
): Promise<GoogleEditTarget | null> {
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
      isInSpace(schema.files, spaceId),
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
 * The picked Google copy an in-place edit tool names. The model should pass the
 * Besidka file id, but models often pass the Google Drive id they saw in a
 * link, so a Drive id is accepted when one of this user's picked Google
 * rows holds it. A read or a refresh adds another copy of the same Drive
 * file, so the newest row is used. Either way the Drive id that is called
 * comes from the user's `files` row, never from the model alone.
 */
export async function readPickedEditTarget(
  db: DbClient,
  userId: number,
  spaceId: SpaceId,
  fileId: string,
): Promise<GoogleEditTarget | null> {
  return await readPickedByBesidkaId(db, userId, spaceId, fileId)
    ?? await readPickedByDriveId(db, userId, spaceId, fileId)
}

export async function readEditAccessToken(
  input: GoogleEditCallInput,
): Promise<
  | { ok: true, accessToken: string }
  | { ok: false, code: GoogleEditAccessCode }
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
        googleEdit: { tokenError: 'failed', ...exceptionSummary(exception) },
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

export function classifyEditFailure(
  status: number,
  body: Record<string, unknown> | null,
  token?: GoogleTokenSpec,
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
    return {
      code: token?.clientMode === 'byo' ? 'api_disabled_own' : 'api_disabled',
      ...detail,
    }
  }

  if (status === 403) {
    return { code: 'google_refused', ...detail }
  }

  return { code: 'failed', ...detail }
}

interface EditTargetMetadata {
  body: Record<string, unknown>
  canEdit: boolean
  canComment: boolean
}

type EditTargetRefusal = GoogleAnswerFailure | GoogleEditAccessCode

async function readEditTargetMetadata(
  input: GoogleEditCallInput,
  target: GoogleEditTarget,
  accessToken: string,
  mimeType: string,
): Promise<
  | { ok: true, metadata: EditTargetMetadata }
  | { ok: false, refusal: EditTargetRefusal }
> {
  const url = `${DRIVE_FILES_URL}/${target.driveFileId}`
    + `?supportsAllDrives=true&fields=${encodeURIComponent(TARGET_FIELDS)}`
  const response = await googleFetchJson(
    url,
    { method: 'GET', headers: { authorization: `Bearer ${accessToken}` } },
    googleEditFetchOptions(input),
  )

  if (!response.ok || !response.body) {
    return {
      ok: false,
      refusal: classifyEditFailure(
        response.status,
        response.body,
        input.token,
      ),
    }
  }

  const body = response.body
  const capabilities = body.capabilities as
    | { canEdit?: unknown, canComment?: unknown }
    | undefined

  if (body.mimeType !== mimeType) {
    return { ok: false, refusal: 'wrong_type' }
  }

  if (body.trashed === true) {
    return { ok: false, refusal: 'not_found' }
  }

  return {
    ok: true,
    metadata: {
      body,
      canEdit: capabilities?.canEdit === true,
      canComment: capabilities?.canComment === true,
    },
  }
}

/**
 * The live Drive check before every write that changes a file directly or
 * that may run without asking: a Google file of `mimeType` the user owns, not
 * shared with anyone, outside any shared drive, not trashed and editable.
 * Every unstated value counts as not allowed: only an explicit
 * `shared: false` and `ownedByMe: true` pass.
 */
export async function checkEditTarget(
  input: GoogleEditCallInput,
  target: GoogleEditTarget,
  accessToken: string,
  mimeType: string,
): Promise<EditTargetRefusal | null> {
  const read = await readEditTargetMetadata(
    input,
    target,
    accessToken,
    mimeType,
  )

  if (!read.ok) {
    return read.refusal
  }

  const { body, canEdit } = read.metadata
  const isOwnUnshared = body.ownedByMe === true
    && body.shared === false
    && (body.driveId === undefined || body.driveId === null)

  if (!isOwnUnshared) {
    return 'not_own_unshared'
  }

  return canEdit ? null : 'no_edit_access'
}

/**
 * The live Drive check before suggestions in a Doc that may be shared, owned
 * by someone else or on a shared drive: a file of `mimeType`, not trashed,
 * that the user may edit or comment on. `canEdit` tells the caller whether
 * Google gives a revision id, which it does only to an editor.
 */
export async function checkSuggestTarget(
  input: GoogleEditCallInput,
  target: GoogleEditTarget,
  accessToken: string,
  mimeType: string,
): Promise<
  | { ok: true, canEdit: boolean }
  | { ok: false, refusal: EditTargetRefusal | 'no_suggest_access' }
> {
  const read = await readEditTargetMetadata(
    input,
    target,
    accessToken,
    mimeType,
  )

  if (!read.ok) {
    return read
  }

  const { canEdit, canComment } = read.metadata

  return canEdit || canComment
    ? { ok: true, canEdit }
    : { ok: false, refusal: 'no_suggest_access' }
}

/**
 * Makes every stored copy of an edited file outdated. Drive shows a new
 * `modifiedTime` only minutes after a write through the Docs or Sheets API,
 * and a copy is reused while that time is the same, so without this the next
 * read would answer with the text from before the edit. A copy without
 * `external_modified_at` is never reused. `onWrite` lets the send forget
 * which copy it already refreshed. A failure here never changes the answer
 * of a write that already happened.
 */
async function outdateCopies(
  input: GoogleEditCallInput,
  target: GoogleEditTarget,
): Promise<void> {
  input.onWrite?.(target.driveFileId)

  try {
    await input.db
      .update(schema.files)
      .set({ externalModifiedAt: null })
      .where(and(
        eq(schema.files.userId, input.userId),
        isInReachableSpace(schema.files),
        eq(schema.files.externalSource, 'google'),
        eq(schema.files.externalId, target.driveFileId),
      ))
  } catch (exception) {
    input.logger.set({
      attributes: {
        googleEdit: { outdateCopies: 'failed', ...exceptionSummary(exception) },
      },
    })
  }
}

/**
 * Runs the request that changes the file. The stored copies become outdated
 * whatever the answer, because a write that timed out or failed on Google's
 * side may still have happened.
 */
export async function runEditWrite<T>(
  input: GoogleEditCallInput,
  target: GoogleEditTarget,
  write: () => Promise<T>,
): Promise<T> {
  try {
    return await write()
  } finally {
    await outdateCopies(input, target)
  }
}

/**
 * Runs a step before any write. A timeout or network failure there changed
 * nothing, so it becomes the definite `unavailable` refusal instead of an
 * error that reads as a write that may or may not have happened.
 */
export async function beforeEditWrite<T>(
  input: GoogleEditCallInput,
  step: () => Promise<T>,
): Promise<T | GoogleAnswerFailure> {
  try {
    return await step()
  } catch (exception) {
    input.logger.set({
      attributes: {
        googleEdit: { readError: true, ...exceptionSummary(exception) },
      },
    })

    return { code: 'unavailable' }
  }
}
