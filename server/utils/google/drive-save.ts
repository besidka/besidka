import type { KVNamespace } from '@cloudflare/workers-types'
import { and, eq, isNull } from 'drizzle-orm'
import {
  GOOGLE_DRIVE_SAVE_FAILURE_MESSAGES,
  GOOGLE_DRIVE_SAVE_CLAIM_MAX_AGE_MS,
  GOOGLE_DRIVE_SAVE_MAX_BYTES,
  GOOGLE_DRIVE_SAVE_PENDING_PREFIX,
  readSavedDriveCopyId,
} from '#shared/utils/google-drive-tools'
import type {
  DriveSaveFailureCode,
  DriveSaveResult,
  DriveSavedFile,
} from '#shared/utils/google-drive-tools'
import {
  buildDriveFileLink,
  getDriveConversionTarget,
  isDriveFileId,
  sanitizeDriveFileName,
  stripOfficeExtension,
} from '#shared/utils/google-drive'
import type { DriveConversionTarget } from '#shared/utils/google-drive'
import * as schema from '~~/server/db/schema'
import { decodePublicId } from '~~/server/utils/custom-db-types'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import type { LoggerLike } from '~~/server/utils/files/logger'
import {
  classifyDriveFailure,
  fetchDriveFileParents,
  fetchDriveFolderAccess,
} from '~~/server/utils/google/drive'
import type { DriveFolderAccessResult } from '~~/server/utils/google/drive'
import { checkOfficeConvertContent } from '~~/server/utils/google/drive-convert-check'
import { createDriveFile } from '~~/server/utils/google/drive-upload'
import {
  GOOGLE_DRIVE_PICKED_TOKEN,
  getGoogleAccessToken,
} from '~~/server/utils/google/tokens'
import type { GoogleTokenSpec } from '~~/server/utils/google/tokens'
import { isInGivenSpace, isInReachableSpace } from '~~/server/utils/spaces/filters'
import type { SpaceId } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

type OwnedFileTarget
  = | { fileId: string }
    | { storageKey: string }

export type DriveSaveTarget
  = | OwnedFileTarget
    | { documentId: string }

export interface SaveFileToDriveInput {
  db: DbClient
  kv: KVNamespace
  userId: number
  /** A save from a chat takes only files of the space of that chat. */
  spaceId?: SpaceId
  /**
   * Throws when the space of the file does not allow Google. A save without
   * a `spaceId` finds a file of any space, so the space of the request says
   * nothing about it.
   */
  assertSpaceAllowed?: (spaceId: SpaceId) => Promise<unknown>
  target: DriveSaveTarget
  name?: string
  convert?: boolean
  nextToFileId?: string
  logger: LoggerLike
  token?: GoogleTokenSpec
}

const GATE_REFUSED_STATUS = 404

interface OwnedFileRow {
  id: string
  name: string
  type: string
  size: number
  storageKey: string
  externalSource: string | null
  driveCopyId: string | null
  organizationId: SpaceId
}

function failed(code: DriveSaveFailureCode): DriveSaveResult {
  return {
    status: 'failed',
    code,
    message: GOOGLE_DRIVE_SAVE_FAILURE_MESSAGES[code],
  }
}

interface SavePlacement {
  isConverted: boolean
  isPlacedNextTo: boolean
}

const UNPLACED: SavePlacement = { isConverted: false, isPlacedNextTo: false }

function toSaved(
  file: Pick<OwnedFileRow, 'id' | 'name'>,
  driveFileId: string,
  isAlreadySaved: boolean,
  placement: SavePlacement = UNPLACED,
): DriveSavedFile {
  return {
    fileId: file.id,
    driveFileId,
    name: file.name,
    link: buildDriveFileLink(driveFileId),
    isAlreadySaved,
    ...placement,
  }
}

function buildDriveName(
  name: string,
  conversion: DriveConversionTarget | null,
): string {
  return conversion ? stripOfficeExtension(name, conversion.officeFormat) : name
}

const BESIDKA_PUBLIC_ID_PATTERN = /^[A-Za-z0-9]{1,64}$/

/**
 * Whether a Besidka public id from a model or a request decodes to a row id.
 * One that does not would reach D1 as NaN, so it is refused like an unknown
 * id before any query. The alphanumeric shape is checked first, because the
 * decoder throws on a character outside its alphabet (`-`, `_`, a space).
 */
export function isDecodableBesidkaId(value: string): boolean {
  if (!BESIDKA_PUBLIC_ID_PATTERN.test(value)) {
    return false
  }

  const decoded = decodePublicId(value)

  return Number.isSafeInteger(decoded) && decoded > 0
}

async function readNextToOriginal(
  input: SaveFileToDriveInput,
  nextToFileId: string,
): Promise<string | null> {
  if (!isDecodableBesidkaId(nextToFileId)) {
    return null
  }

  const [row] = await input.db
    .select({ externalId: schema.files.externalId })
    .from(schema.files)
    .where(and(
      eq(schema.files.id, nextToFileId),
      eq(schema.files.userId, input.userId),
      isInGivenSpace(schema.files, input.spaceId),
      eq(schema.files.externalSource, 'google'),
    ))
    .limit(1)

  return isDriveFileId(row?.externalId) ? row.externalId : null
}

/**
 * A folder Besidka may write a new file into: the user's own, not shared
 * with anyone, outside any shared drive, and open to new files. An unstated
 * owner, sharing state or add capability counts as not allowed: only an
 * explicit `shared: false` passes.
 */
function isOwnUnsharedFolder(
  folder: Extract<DriveFolderAccessResult, { ok: true }>,
): boolean {
  return folder.ownedByMe === true
    && folder.shared === false
    && folder.driveId === null
    && folder.canAddChildren === true
}

async function readOriginalFolderId(
  input: SaveFileToDriveInput,
  accessToken: string,
  originalDriveId: string,
): Promise<string | null> {
  try {
    const original = await fetchDriveFileParents(
      originalDriveId,
      { accessToken },
    )

    if (!original.ok) {
      input.logger.set({
        attributes: {
          googleDriveSave: { parentRead: 'refused', status: original.status },
        },
      })

      return null
    }

    const [parentId] = original.parents
    const isUsable = !original.isInSharedDrive
      && original.parents.length === 1
      && !!parentId

    if (!isUsable) {
      input.logger.set({
        attributes: {
          googleDriveSave: {
            parentRead: original.isInSharedDrive ? 'shared_drive' : 'no_parent',
          },
        },
      })

      return null
    }

    const folder = await fetchDriveFolderAccess(parentId, { accessToken })

    if (!folder.ok) {
      input.logger.set({
        attributes: {
          googleDriveSave: { folderRead: 'refused', status: folder.status },
        },
      })

      return null
    }

    if (!isOwnUnsharedFolder(folder)) {
      input.logger.set({
        attributes: { googleDriveSave: { folderRead: 'shared_or_not_own' } },
      })

      return null
    }

    return parentId
  } catch (exception) {
    input.logger.set({
      attributes: {
        googleDriveSave: {
          parentRead: 'failed',
          ...exceptionSummary(exception),
        },
      },
    })

    return null
  }
}

function refuseConvertContent(
  input: SaveFileToDriveInput,
  bytes: Uint8Array,
  conversion: DriveConversionTarget,
): DriveSaveFailureCode | null {
  const verdict = checkOfficeConvertContent(bytes, conversion.officeFormat)

  if (verdict === 'ok') {
    return null
  }

  input.logger.set({
    attributes: { googleDriveSave: { convertCheck: verdict } },
  })

  return verdict === 'external_content'
    ? 'convert_external_content'
    : 'not_convertible'
}

async function readOwnedFile(
  db: DbClient,
  userId: number,
  target: OwnedFileTarget,
  spaceId?: SpaceId,
): Promise<OwnedFileRow | null> {
  if ('fileId' in target && !isDecodableBesidkaId(target.fileId)) {
    return null
  }

  const [row] = await db
    .select({
      id: schema.files.id,
      name: schema.files.name,
      type: schema.files.type,
      size: schema.files.size,
      storageKey: schema.files.storageKey,
      externalSource: schema.files.externalSource,
      driveCopyId: schema.files.driveCopyId,
      organizationId: schema.files.organizationId,
    })
    .from(schema.files)
    .where(and(
      'fileId' in target
        ? eq(schema.files.id, target.fileId)
        : eq(schema.files.storageKey, target.storageKey),
      eq(schema.files.userId, userId),
      isInGivenSpace(schema.files, spaceId),
    ))
    .limit(1)

  return row ?? null
}

export interface OwnedDocumentLink {
  fileId: string | null
  isGoogleDerived: boolean
}

export async function readOwnedDocumentLink(
  db: DbClient,
  userId: number,
  documentId: string,
  spaceId?: SpaceId,
): Promise<OwnedDocumentLink | null> {
  if (!isDecodableBesidkaId(documentId)) {
    return null
  }

  const [document] = await db
    .select({
      fileId: schema.documents.fileId,
      googleDerivedAt: schema.documents.googleDerivedAt,
    })
    .from(schema.documents)
    .where(and(
      eq(schema.documents.id, documentId),
      eq(schema.documents.userId, userId),
      isInGivenSpace(schema.documents, spaceId),
    ))
    .limit(1)

  return document
    ? {
      fileId: document.fileId,
      isGoogleDerived: !!document.googleDerivedAt,
    }
    : null
}

async function resolveFileTarget(
  db: DbClient,
  userId: number,
  target: DriveSaveTarget,
  spaceId: SpaceId | undefined,
): Promise<
  | { ok: true, target: OwnedFileTarget }
  | { ok: false, code: DriveSaveFailureCode }
> {
  if (!('documentId' in target)) {
    return { ok: true, target }
  }

  const document = await readOwnedDocumentLink(
    db,
    userId,
    target.documentId,
    spaceId,
  )

  if (!document) {
    return { ok: false, code: 'not_found' }
  }

  if (!document.fileId) {
    return { ok: false, code: 'document_not_ready' }
  }

  return { ok: true, target: { fileId: document.fileId } }
}

function classifyUploadFailure(
  status: number,
  reason: string | null,
): DriveSaveFailureCode {
  if (reason === 'storageQuotaExceeded') {
    return 'drive_full'
  }

  const code = classifyDriveFailure(status, reason)

  if (code === 'reauthorize') {
    return 'reauthorize'
  }

  if (code === 'rate_limited') {
    return 'rate_limited'
  }

  if (code === 'no_access' || code === 'not_found') {
    return 'no_access'
  }

  return status === 413 ? 'too_large' : 'failed'
}

async function readAccessToken(
  input: SaveFileToDriveInput,
): Promise<
  | { ok: true, accessToken: string }
  | { ok: false, code: DriveSaveFailureCode }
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
      code: token.status === 'not_connected'
        ? 'not_connected'
        : 'reauthorize',
    }
  } catch (exception) {
    input.logger.set({
      attributes: {
        googleDriveSave: {
          tokenError: 'failed',
          ...exceptionSummary(exception),
        },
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

async function readStoredBytes(
  storageKey: string,
): Promise<Uint8Array | null> {
  const stored = await useFileStorage().get(storageKey)

  if (!stored) {
    return null
  }

  return new Uint8Array(await stored.arrayBuffer())
}

function readPendingClaim(driveCopyId: string | null): number | null {
  if (!driveCopyId?.startsWith(GOOGLE_DRIVE_SAVE_PENDING_PREFIX)) {
    return null
  }

  const claimedAt = Number(
    driveCopyId.slice(GOOGLE_DRIVE_SAVE_PENDING_PREFIX.length),
  )

  return Number.isFinite(claimedAt) ? claimedAt : 0
}

function isLiveClaim(driveCopyId: string | null): boolean {
  const claimedAt = readPendingClaim(driveCopyId)

  return claimedAt !== null
    && Date.now() - claimedAt < GOOGLE_DRIVE_SAVE_CLAIM_MAX_AGE_MS
}

/**
 * Takes the save of one file with one atomic update of `drive_copy_id`: the
 * column goes from empty (or from an abandoned claim) to a timestamped
 * pending value, so two parallel saves cannot both reach Google. The loser
 * of the update reads the row again: a recorded copy answers
 * `already_saved`, a live claim answers `busy`.
 */
async function claimSave(
  input: SaveFileToDriveInput,
  file: OwnedFileRow,
): Promise<
  | { ok: true, claim: string }
  | { ok: false, result: DriveSaveResult }
> {
  const claim = `${GOOGLE_DRIVE_SAVE_PENDING_PREFIX}${Date.now()}`
  const isClaimable = file.driveCopyId
    ? eq(schema.files.driveCopyId, file.driveCopyId)
    : isNull(schema.files.driveCopyId)
  const claimed = await input.db
    .update(schema.files)
    .set({ driveCopyId: claim })
    .where(and(
      eq(schema.files.id, file.id),
      eq(schema.files.userId, input.userId),
      isInReachableSpace(schema.files),
      isClaimable,
    ))
    .returning({ id: schema.files.id })

  if (claimed.length > 0) {
    return { ok: true, claim }
  }

  const current = await readOwnedFile(
    input.db,
    input.userId,
    { fileId: file.id },
  )

  const concurrentCopyId = readSavedDriveCopyId(current?.driveCopyId)

  if (concurrentCopyId) {
    return {
      ok: false,
      result: {
        status: 'already_saved',
        saved: toSaved(file, concurrentCopyId, true),
      },
    }
  }

  return { ok: false, result: failed(current ? 'busy' : 'not_found') }
}

async function releaseClaim(
  input: SaveFileToDriveInput,
  file: OwnedFileRow,
  claim: string,
): Promise<void> {
  try {
    await input.db
      .update(schema.files)
      .set({ driveCopyId: null })
      .where(and(
        eq(schema.files.id, file.id),
        eq(schema.files.userId, input.userId),
        isInReachableSpace(schema.files),
        eq(schema.files.driveCopyId, claim),
      ))
  } catch (exception) {
    input.logger.set({
      attributes: {
        googleDriveSave: {
          releaseError: 'failed',
          ...exceptionSummary(exception),
        },
      },
    })
  }
}

async function recordDriveCopy(
  input: SaveFileToDriveInput,
  file: OwnedFileRow,
  claim: string,
  driveFile: { id: string, name: string },
  placement: SavePlacement,
): Promise<DriveSaveResult> {
  const recorded = await input.db
    .update(schema.files)
    .set({ driveCopyId: driveFile.id })
    .where(and(
      eq(schema.files.id, file.id),
      eq(schema.files.userId, input.userId),
      isInReachableSpace(schema.files),
      eq(schema.files.driveCopyId, claim),
    ))
    .returning({ id: schema.files.id })

  if (recorded.length === 0) {
    input.logger.set({
      attributes: { googleDriveSave: { claimLost: true } },
    })

    return failed('not_recorded')
  }

  return {
    status: 'saved',
    saved: toSaved(
      { id: file.id, name: driveFile.name },
      driveFile.id,
      false,
      placement,
    ),
  }
}

/**
 * Saves ONE of the user's Besidka files to their Google Drive as a new file
 * created by the app (`drive.file`), the single function behind the model
 * tool and the "Save to Google Drive" button. `token` is the token it asks
 * for: Besidka's `drive.file` client unless the model tool's send bound the
 * own client (`drive`); the button always uses Besidka's. It never
 * overwrites: a file that already has a Drive copy (`files.drive_copy_id`)
 * answers with that copy and makes no request to Google; the Drive id is
 * written back with a
 * compare-and-set on the empty column, so two parallel saves leave one
 * recorded copy. A copy of a Drive file (`external_source`) is refused, it
 * already lives in Drive. The checks that need no Google run before the
 * token is read. Logs ids and counts only, never a name, a token or bytes.
 *
 * A `documentId` target is a `create_document` id, not a file id: it is
 * resolved through the user's own `documents` row to its file, and a
 * document whose file does not exist yet (not rendered and finalized)
 * answers `document_not_ready`. A document id is never read as a file id,
 * because every public id is the same encoding and would decode to another
 * row of `files`.
 *
 * `convert` uploads an .xlsx, .docx or .pptx with the Google-native target
 * type, so Drive makes a Google Sheet, Doc or Slides file of it (the Office
 * extension leaves the name); any other type is refused before Google is
 * called, and so is an Office file that would make Google fetch content
 * from the internet (`checkOfficeConvertContent`:
 * `convert_external_content`; a package it cannot check is
 * `not_convertible`). `nextToFileId` is the Besidka file id of one of the
 * user's Google copies: the save reads the Drive original's folder, then the
 * folder itself, and uploads into it only when the folder is the user's own,
 * not shared, outside any shared drive and open to new files. When the
 * original has no single folder, sits on a shared drive, cannot be read, its
 * folder fails that check or cannot be read, or the upload into that folder
 * is refused, it uploads to My Drive and says so (`isPlacedNextTo: false`).
 * Never writes into a shared folder or a shared drive.
 */
export async function saveFileToGoogleDrive(
  input: SaveFileToDriveInput,
): Promise<DriveSaveResult> {
  const resolved = await resolveFileTarget(
    input.db,
    input.userId,
    input.target,
    input.spaceId,
  )

  if (!resolved.ok) {
    return failed(resolved.code)
  }

  const file = await readOwnedFile(
    input.db,
    input.userId,
    resolved.target,
    input.spaceId,
  )

  if (!file) {
    return failed('not_found')
  }

  await input.assertSpaceAllowed?.(file.organizationId)

  if (file.externalSource) {
    return failed('drive_copy')
  }

  const savedCopyId = readSavedDriveCopyId(file.driveCopyId)

  if (savedCopyId) {
    return {
      status: 'already_saved',
      saved: toSaved(file, savedCopyId, true),
    }
  }

  if (isLiveClaim(file.driveCopyId)) {
    return failed('busy')
  }

  if (file.size <= 0) {
    return failed('empty')
  }

  if (file.size > GOOGLE_DRIVE_SAVE_MAX_BYTES) {
    return failed('too_large')
  }

  const conversion = input.convert ? getDriveConversionTarget(file.type) : null

  if (input.convert && !conversion) {
    return failed('not_convertible')
  }

  let originalDriveId: string | null = null

  if (input.nextToFileId) {
    originalDriveId = await readNextToOriginal(input, input.nextToFileId)

    if (!originalDriveId) {
      return failed('next_to_not_found')
    }
  }

  const claimed = await claimSave(input, file)

  if (!claimed.ok) {
    return claimed.result
  }

  let keepsClaim = false

  try {
    const token = await readAccessToken(input)

    if (!token.ok) {
      return failed(token.code)
    }

    const bytes = await readStoredBytes(file.storageKey)

    if (!bytes) {
      return failed('content_missing')
    }

    if (bytes.byteLength > GOOGLE_DRIVE_SAVE_MAX_BYTES) {
      return failed('too_large')
    }

    const contentRefusal = conversion
      ? refuseConvertContent(input, bytes, conversion)
      : null

    if (contentRefusal) {
      return failed(contentRefusal)
    }

    const driveName = buildDriveName(
      sanitizeDriveFileName(input.name?.trim() || file.name),
      conversion,
    )
    const parentId = originalDriveId
      ? await readOriginalFolderId(input, token.accessToken, originalDriveId)
      : null
    const upload = {
      accessToken: token.accessToken,
      name: driveName,
      mediaType: file.type,
      bytes,
      ...(conversion ? { targetMimeType: conversion.mimeType } : {}),
    }

    keepsClaim = true

    let created = await createDriveFile({
      ...upload,
      ...(parentId ? { parentId } : {}),
    })
    let isPlacedNextTo = parentId !== null

    if (
      !created.ok
      && parentId
      && classifyUploadFailure(created.status, created.reason) === 'no_access'
    ) {
      input.logger.set({
        attributes: {
          googleDriveSave: { parentRefused: true, status: created.status },
        },
      })

      created = await createDriveFile(upload)
      isPlacedNextTo = false
    }

    if (!created.ok) {
      keepsClaim = false
      const code = classifyUploadFailure(created.status, created.reason)

      input.logger.set({
        attributes: {
          googleDriveSave: { failure: code, status: created.status },
        },
      })

      return failed(code)
    }

    const result = await recordDriveCopy(
      input,
      file,
      claimed.claim,
      { id: created.driveFileId, name: driveName },
      { isConverted: conversion !== null, isPlacedNextTo },
    )

    input.logger.set({
      attributes: {
        googleDriveSave: {
          outcome: result.status,
          bytes: bytes.byteLength,
          converted: conversion !== null,
          nextToRequested: !!input.nextToFileId,
          placedNextTo: isPlacedNextTo,
        },
      },
    })

    return result
  } catch (exception) {
    input.logger.set({
      attributes: {
        googleDriveSave: {
          error: 'failed',
          ...exceptionSummary(exception),
          afterUploadStarted: keepsClaim,
        },
      },
    })

    return failed(keepsClaim ? 'unconfirmed' : 'failed')
  } finally {
    if (!keepsClaim) {
      await releaseClaim(input, file, claimed.claim)
    }
  }
}
