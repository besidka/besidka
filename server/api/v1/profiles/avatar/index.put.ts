import { createError } from 'evlog'
import { defineEventHandler, getRequestHeader } from 'nuxt/server'
import {
  PROFILE_AVATAR_CROP_HEADER,
  PROFILE_AVATAR_MAX_BYTES,
  isProfileAvatarMediaType,
} from '#shared/utils/profile-avatar'
import { normalizeMediaType } from '#shared/utils/files'
import {
  getEffectiveUserFilePolicy,
  getUserStorageUsageBytes,
} from '~~/server/utils/files/file-governance'
import {
  assertUploadContentLength,
  decodeUploadFileName,
  readUploadBody,
} from '~~/server/utils/files/upload-request'
import { createStorageFullError } from '~~/server/utils/storage/errors'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import {
  enforceProfileAvatarRateLimit,
} from '~~/server/utils/profile-avatar/rate-limit'
import {
  createProfileAvatarTooLargeError,
  storeProfileAvatarBytes,
} from '~~/server/utils/profile-avatar/store'

/**
 * Sets the user's profile photo from the raw request body (PNG, JPEG or
 * WebP, up to 5 MB, within the storage allowance). With the
 * `x-avatar-crop: 1` header the body is the square the user cropped, and
 * users with image transforms in their plan get it saved as a 512 px WebP.
 */
export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)
  const session = await useUserSession()

  if (!session) {
    throw useUnauthorizedError()
  }

  const userId = parseInt(session.user.id)

  await requireLegalConsent(userId)
  await enforceProfileAvatarRateLimit(userId, event)

  const declaredType = normalizeMediaType(
    getRequestHeader(event, 'content-type') || '',
  )
  const fileName = decodeUploadFileName(
    getRequestHeader(event, 'x-filename'),
  )

  if (!fileName || !declaredType || !isProfileAvatarMediaType(declaredType)) {
    throw createError({
      message: 'Choose a PNG, JPEG or WebP image',
      status: 415,
      why: 'Profile photos can be PNG, JPEG or WebP',
    })
  }

  const [policy, totalFilesSize] = await Promise.all([
    getEffectiveUserFilePolicy(userId),
    getUserStorageUsageBytes(userId),
  ])
  const quota = {
    usedBytes: totalFilesSize,
    totalBytes: policy.maxStorageBytes,
  }
  const contentLength = assertUploadContentLength(
    getRequestHeader(event, 'content-length'),
    quota,
  )

  if (contentLength !== null && contentLength > PROFILE_AVATAR_MAX_BYTES) {
    throw createProfileAvatarTooLargeError()
  }

  const remainingStorageBytes = policy.maxStorageBytes - totalFilesSize
  const isLimitedByStorage = remainingStorageBytes < PROFILE_AVATAR_MAX_BYTES
  const fileData = await readUploadBody(
    event.req.body,
    Math.min(remainingStorageBytes, PROFILE_AVATAR_MAX_BYTES),
    quota,
    isLimitedByStorage
      ? () => {
        return createStorageFullError(quota)
      }
      : createProfileAvatarTooLargeError,
  )

  return await storeProfileAvatarBytes({
    userId,
    fileName,
    fileData,
    declaredType,
    wantsCrop: getRequestHeader(event, PROFILE_AVATAR_CROP_HEADER) === '1',
    policy,
    totalFilesSize,
    logger,
  })
})
