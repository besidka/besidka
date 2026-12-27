import { createError } from 'evlog'
import { PROFILE_AVATAR_MAX_BYTES } from '#shared/utils/profile-avatar'
import { resolveOwnedImageFiles } from '~~/server/utils/documents/images'
import type { LoggerLike } from '~~/server/utils/files/logger'
import {
  createProfileAvatarTooLargeError,
  storeProfileAvatarBytes,
} from '~~/server/utils/profile-avatar/store'
import type { SaveProfileAvatarResult } from '~~/server/utils/profile-avatar/store'
import { enforceProfileAvatarRateLimit } from '~~/server/utils/profile-avatar/rate-limit'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import type { SpaceId } from '~~/server/utils/spaces/filters'

/**
 * The longest base64 text `set_profile_photo` accepts: an authenticated MCP
 * request body is capped at 512 KiB, so about 360 KB of image fits.
 */
export const PROFILE_PHOTO_BASE64_MAX_CHARS = 480_000

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/

function decodeBase64(text: string): Uint8Array {
  const compact = text
    .replace(/^data:image\/[a-z]+;base64,/i, '')
    .replace(/\s+/g, '')

  if (!compact || compact.length % 4 !== 0 || !BASE64_PATTERN.test(compact)) {
    throw createError({
      message: 'imageBase64 is not valid base64',
      status: 400,
      fix: 'Send the image bytes as base64, or pass fileId instead',
    })
  }

  return Uint8Array.from(atob(compact), (character) => {
    return character.charCodeAt(0)
  })
}

async function readOwnedImage(
  db: ReturnType<typeof useDb>,
  userId: number,
  spaceId: SpaceId,
  fileId: string,
): Promise<{ bytes: Uint8Array, name: string }> {
  const { files } = await resolveOwnedImageFiles(db, userId, [fileId], {
    spaceId,
    ownFilesOnly: true,
  })
  const [file] = files

  if (!file) {
    throw createError({
      message: 'Image not found',
      status: 404,
      why: 'No PNG, JPEG or WebP image of yours has this id',
      fix: 'Use the file_id of an image attached to the chat or from '
        + 'list_files',
    })
  }

  if (file.size > PROFILE_AVATAR_MAX_BYTES) {
    throw createProfileAvatarTooLargeError()
  }

  const object = await useFileStorage().get(file.storageKey)

  if (!object) {
    throw createError({
      message: 'Image not found',
      status: 404,
    })
  }

  return {
    bytes: new Uint8Array(await object.arrayBuffer()),
    name: `profile-photo-${file.id}`,
  }
}

/**
 * Sets the profile photo from a chat or MCP tool: an image the user owns
 * (by file id) or base64 bytes. The photo is saved as it is, with the same
 * consent, limit, type, storage and rate checks as the profile dialog, and
 * no crop.
 */
export async function setProfilePhotoFromTool(input: {
  db: ReturnType<typeof useDb>
  userId: number
  spaceId: SpaceId
  fileId?: string
  imageBase64?: string
  logger: LoggerLike
}): Promise<SaveProfileAvatarResult> {
  const hasFileId = !!input.fileId
  const hasBase64 = !!input.imageBase64

  if (hasFileId === hasBase64) {
    throw createError({
      message: 'Pass exactly one of fileId or imageBase64',
      status: 400,
    })
  }

  await requireLegalConsent(input.userId, input.db)
  await enforceProfileAvatarRateLimit(input.userId)

  const source = input.fileId
    ? await readOwnedImage(
      input.db,
      input.userId,
      input.spaceId,
      input.fileId,
    )
    : { bytes: decodeBase64(input.imageBase64!), name: 'profile-photo' }

  return await storeProfileAvatarBytes({
    userId: input.userId,
    fileName: source.name,
    fileData: source.bytes,
    logger: input.logger,
  })
}
