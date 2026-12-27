import { createError } from 'evlog'
import { and, eq, inArray } from 'drizzle-orm'
import { withDerivedKeys } from '#shared/utils/office-files'
import type { FilePolicy } from '#shared/types/files.d'
import {
  PROFILE_AVATAR_MAX_BYTES,
  PROFILE_AVATAR_OUTPUT_SIZE,
  buildProfileAvatarPath,
  formatProfileAvatarMaxSize,
  getProfileAvatarExtension,
  getProfileAvatarStorageKey,
  parseProfileAvatarPath,
} from '#shared/utils/profile-avatar'
import type { ProfileAvatarMediaType } from '#shared/utils/profile-avatar'
import * as schema from '~~/server/db/schema'
import { invalidateStorageCache } from '~~/server/api/v1/storage/index.get'
import { persistFile } from '~~/server/utils/files/persist-file'
import type { LoggerLike } from '~~/server/utils/files/logger'
import {
  hasImageTransformsInPlan,
} from '#shared/utils/image-upload-format'
import {
  getEffectiveUserFilePolicy,
  getUserStorageUsageBytes,
  releaseImageTransformSlots,
  reserveImageTransformSlots,
} from '~~/server/utils/files/file-governance'
import { createStorageFullError } from '~~/server/utils/storage/errors'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import {
  stripProfileAvatarMetadata,
} from '~~/server/utils/profile-avatar/strip-metadata'

const PROFILE_AVATAR_FILE_SOURCE = 'avatar' as const

/**
 * The real type of the bytes, from their signature: PNG, JPEG or WebP. A
 * file whose bytes do not match the type it was sent as is refused, because
 * the photo is served back with the stored type.
 */
export function sniffProfileAvatarMediaType(
  bytes: Uint8Array,
): ProfileAvatarMediaType | null {
  const isPng = bytes.length >= 8
    && bytes[0] === 0x89
    && bytes[1] === 0x50
    && bytes[2] === 0x4E
    && bytes[3] === 0x47
    && bytes[4] === 0x0D
    && bytes[5] === 0x0A
    && bytes[6] === 0x1A
    && bytes[7] === 0x0A

  if (isPng) {
    return 'image/png'
  }

  const isJpeg = bytes.length >= 3
    && bytes[0] === 0xFF
    && bytes[1] === 0xD8
    && bytes[2] === 0xFF

  if (isJpeg) {
    return 'image/jpeg'
  }

  const ascii = (start: number, end: number) => {
    return String.fromCharCode(...bytes.subarray(start, end))
  }
  const isWebp = bytes.length >= 12
    && ascii(0, 4) === 'RIFF'
    && ascii(8, 12) === 'WEBP'

  return isWebp ? 'image/webp' : null
}

export interface CropProfileAvatarResult {
  fileData: Uint8Array
  mediaType: ProfileAvatarMediaType
  cropped: boolean
  reason?: string
}

/**
 * Saves the cropped photo as a square WebP of `PROFILE_AVATAR_OUTPUT_SIZE`
 * px, taking one image transform slot. The browser already cut the square
 * (so the photo's own rotation is applied the way the user saw it); the
 * transform sizes it, saves it as WebP and drops the photo's metadata. No
 * transforms in the plan, no slot left or a failed transform keeps the
 * bytes as they came.
 */
export async function cropProfileAvatar(input: {
  userId: number
  policy: FilePolicy
  fileData: Uint8Array
  mediaType: ProfileAvatarMediaType
  logger: LoggerLike
}): Promise<CropProfileAvatarResult> {
  const untouched = (reason: string): CropProfileAvatarResult => {
    return {
      fileData: input.fileData,
      mediaType: input.mediaType,
      cropped: false,
      reason,
    }
  }

  if (!hasImageTransformsInPlan(input.policy)) {
    return untouched('not-in-plan')
  }

  const reservation = await reserveImageTransformSlots(
    input.userId,
    input.policy,
  )

  if (!reservation.reserved) {
    return untouched(reservation.reason ?? 'no-slot')
  }

  try {
    const transformed = await (
      await useImageTransform()
        .input(input.fileData as unknown as ReadableStream<Uint8Array>)
        .transform({
          width: PROFILE_AVATAR_OUTPUT_SIZE,
          height: PROFILE_AVATAR_OUTPUT_SIZE,
          fit: 'cover',
        })
        .output({ format: 'image/webp', quality: 85 })
    ).response()

    if (!transformed.body) {
      throw new Error('Transform response body was empty')
    }

    const fileData = new Uint8Array(await new Response(
      transformed.body as unknown as ReadableStream<Uint8Array>,
    ).arrayBuffer())

    return {
      fileData,
      mediaType: 'image/webp',
      cropped: true,
    }
  } catch (exception) {
    await releaseImageTransformSlots(input.userId)
    input.logger.set({
      profileAvatar: {
        operation: 'transform-fallback',
        error: exceptionMessage(exception),
      },
    })

    return untouched('transform-failed')
  }
}

async function deleteAvatarObjects(
  storageKeys: string[],
  logger: LoggerLike,
): Promise<boolean> {
  const storage = useFileStorage()
  const keys = withDerivedKeys(storageKeys)

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await storage.delete(keys)

      return true
    } catch (exception) {
      logger.set({
        profileAvatar: {
          operation: 'r2-delete',
          attempt,
          count: storageKeys.length,
          error: exceptionMessage(exception),
        },
      })
    }
  }

  return false
}

/**
 * Deletes uploaded photos: the R2 objects first (one retry), then their
 * `files` rows. When R2 still fails, the rows stay, so storage never counts
 * less than R2 holds; the next photo change or delete tries them again.
 * Returns whether the photos are gone.
 */
async function deleteAvatarRows(
  userId: number,
  rows: { id: string, storageKey: string }[],
  logger: LoggerLike,
): Promise<boolean> {
  if (rows.length === 0) {
    return true
  }

  const isDeleted = await deleteAvatarObjects(rows.map((row) => {
    return row.storageKey
  }), logger)

  if (!isDeleted) {
    return false
  }

  await useDb()
    .delete(schema.files)
    .where(and(
      eq(schema.files.userId, userId),
      inArray(schema.files.id, rows.map((row) => {
        return row.id
      })),
    ))
    .run()

  return true
}

async function findAvatarRows(userId: number) {
  return await useDb()
    .select({
      id: schema.files.id,
      storageKey: schema.files.storageKey,
    })
    .from(schema.files)
    .where(and(
      eq(schema.files.userId, userId),
      eq(schema.files.source, PROFILE_AVATAR_FILE_SOURCE),
    ))
    .all()
}

/**
 * The uploaded photos that the user's current `image` no longer points to.
 * It is read again after the update, so when two uploads overlap, the one
 * that set `image` last keeps its photo and the other is deleted.
 */
async function findReplacedAvatarRows(userId: number) {
  const user = await useDb()
    .select({ image: schema.users.image })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .get()
  const currentName = parseProfileAvatarPath(user?.image)
  const currentKey = currentName
    ? getProfileAvatarStorageKey(userId, currentName)
    : null
  const rows = await findAvatarRows(userId)

  return rows.filter((row) => {
    return row.storageKey !== currentKey
  })
}

async function setUserImage(userId: number, image: string | null) {
  const context = await useServerAuth().$context

  await context.internalAdapter.updateUser(String(userId), { image })
}

export interface SaveProfileAvatarResult {
  image: string
  size: number
  cropped: boolean
}

/**
 * Stores a new profile photo under `avatars/<userId>/`, as a `files` row
 * with `source = 'avatar'` that counts toward the storage allowance, never
 * expires and is shown in no file list. The user's `image` then points to
 * it and the previous photo is deleted. If the user cannot be updated, the
 * new photo is deleted again and the old one stays.
 */
export async function saveProfileAvatar(input: {
  userId: number
  policy: FilePolicy
  totalFilesSize: number
  fileName: string
  fileData: Uint8Array
  mediaType: ProfileAvatarMediaType
  quotaSizeBytes: number
  cropped: boolean
  logger: LoggerLike
}): Promise<SaveProfileAvatarResult> {
  const name = `${crypto.randomUUID()}.`
    + getProfileAvatarExtension(input.mediaType)
  const storedFile = await persistFile({
    userId: input.userId,
    organizationId: null,
    fileName: input.fileName,
    mediaType: input.mediaType,
    fileData: input.fileData,
    quotaSizeBytes: input.quotaSizeBytes,
    source: PROFILE_AVATAR_FILE_SOURCE,
    storageKey: getProfileAvatarStorageKey(input.userId, name),
    neverExpires: true,
    policy: input.policy,
    totalFilesSize: input.totalFilesSize,
    logger: input.logger,
  })
  const image = buildProfileAvatarPath(name)

  try {
    await setUserImage(input.userId, image)
  } catch (exception) {
    input.logger.set({
      profileAvatar: {
        operation: 'user-update',
        error: exceptionMessage(exception),
      },
    })

    await deleteAvatarRows(input.userId, [storedFile], input.logger)
    await invalidateStorageCache(input.userId)

    throw createError({
      message: 'Failed to save the profile photo',
      status: 500,
      fix: 'Try again in a moment',
    })
  }

  const previousRows = await findReplacedAvatarRows(input.userId)

  const isReplacedDeleted = await deleteAvatarRows(
    input.userId,
    previousRows,
    input.logger,
  )

  await invalidateStorageCache(input.userId)

  input.logger.set({
    profileAvatar: {
      operation: 'saved',
      size: storedFile.size,
      cropped: input.cropped,
      replaced: previousRows.length,
      replacedLeft: isReplacedDeleted ? 0 : previousRows.length,
    },
  })

  return {
    image,
    size: storedFile.size,
    cropped: input.cropped,
  }
}

export function createProfileAvatarTooLargeError() {
  return createError({
    message: `The photo is larger than ${formatProfileAvatarMaxSize()}`,
    status: 413,
    why: `Profile photos are limited to ${formatProfileAvatarMaxSize()}`,
    fix: 'Choose a smaller photo',
  })
}

/**
 * Every check a new profile photo passes, whatever brought it (the
 * profile dialog, a chat tool or MCP): at most 5 MB, real PNG, JPEG or
 * WebP bytes (matching the declared type when there is one), room in the
 * storage allowance. A crop is applied only when asked and only for plans
 * with image transforms. The rate limit is the caller's, before it reads
 * any bytes.
 */
export async function storeProfileAvatarBytes(input: {
  userId: number
  fileName: string
  fileData: Uint8Array
  declaredType?: string | null
  wantsCrop?: boolean
  policy?: FilePolicy
  totalFilesSize?: number
  logger: LoggerLike
}): Promise<SaveProfileAvatarResult> {
  if (!input.fileData.byteLength) {
    throw createError({
      message: 'The photo is empty',
      status: 400,
      fix: 'Choose another photo',
    })
  }

  if (input.fileData.byteLength > PROFILE_AVATAR_MAX_BYTES) {
    throw createProfileAvatarTooLargeError()
  }

  const actualType = sniffProfileAvatarMediaType(input.fileData)
  const isTypeMismatch = !!input.declaredType
    && actualType !== input.declaredType

  if (!actualType || isTypeMismatch) {
    throw createError({
      message: 'This file is not a PNG, JPEG or WebP image',
      status: 415,
      why: 'Profile photos can be PNG, JPEG or WebP',
      fix: 'Choose another photo',
    })
  }

  const fileData = stripProfileAvatarMetadata(input.fileData, actualType)

  if (!fileData) {
    throw createError({
      message: 'This image could not be read',
      status: 415,
      why: 'The file looks like an image, but its structure is broken',
      fix: 'Choose another photo',
    })
  }

  const [policy, totalFilesSize] = await Promise.all([
    input.policy ?? getEffectiveUserFilePolicy(input.userId),
    input.totalFilesSize ?? getUserStorageUsageBytes(input.userId),
  ])

  if (totalFilesSize + fileData.byteLength > policy.maxStorageBytes) {
    throw createStorageFullError({
      usedBytes: totalFilesSize,
      totalBytes: policy.maxStorageBytes,
    })
  }

  const prepared = input.wantsCrop
    ? await cropProfileAvatar({
      userId: input.userId,
      policy,
      fileData,
      mediaType: actualType,
      logger: input.logger,
    })
    : {
      fileData,
      mediaType: actualType,
      cropped: false,
    }

  return await saveProfileAvatar({
    userId: input.userId,
    policy,
    totalFilesSize,
    fileName: input.fileName,
    fileData: prepared.fileData,
    mediaType: prepared.mediaType,
    quotaSizeBytes: Math.max(
      fileData.byteLength,
      prepared.fileData.byteLength,
    ),
    cropped: prepared.cropped,
    logger: input.logger,
  })
}

/**
 * Clears the profile photo: every uploaded photo is deleted, then the
 * user's `image` becomes empty (a Google or GitHub avatar goes too). When
 * R2 cannot delete the photos, nothing changes and the user is told to try
 * again, so the photo never stays counted in storage without being shown.
 */
export async function deleteProfileAvatar(
  userId: number,
  logger: LoggerLike,
): Promise<void> {
  const rows = await findAvatarRows(userId)
  const isDeleted = await deleteAvatarRows(userId, rows, logger)

  if (!isDeleted) {
    throw createError({
      message: 'The photo could not be deleted',
      status: 503,
      why: 'The storage did not respond',
      fix: 'Try again in a moment',
    })
  }

  await setUserImage(userId, null)
  await invalidateStorageCache(userId)

  logger.set({
    profileAvatar: {
      operation: 'deleted',
      deleted: rows.length,
    },
  })
}

/**
 * The stored object of an uploaded photo, for its owner's `image` value.
 * Anything that is not an uploaded photo of this user gives `null`.
 */
export async function readProfileAvatarObject(
  userId: number,
  image: string | null | undefined,
) {
  const name = parseProfileAvatarPath(image)

  if (!name) {
    return null
  }

  const object = await useFileStorage().get(
    getProfileAvatarStorageKey(userId, name),
  )

  if (!object) {
    return null
  }

  return {
    body: object.body,
    size: object.size,
    mediaType: object.httpMetadata?.contentType || 'application/octet-stream',
  }
}
