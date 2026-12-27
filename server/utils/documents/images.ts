import { and, eq, inArray } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { decodePublicId } from '~~/server/utils/custom-db-types'
import { isGoogleContentFile } from '~~/server/utils/google/data-guard'
import type { RenderAssetInput } from '~~/workers/doc-renderer/src/contract'
import {
  convertImageForDocument,
  fitsDocumentRenderLimits,
} from '~~/server/utils/documents/convert-image'
import { resolveServerLogger } from '~~/server/utils/files/logger'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { isInSpace } from '~~/server/utils/spaces/filters'
import type { SpaceId } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

export const DOCUMENT_IMAGE_MEDIA_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
] as const

export const DOCUMENT_IMAGES_MAX_TOTAL_BYTES = 20 * 1024 * 1024
export const DOCUMENT_IMAGE_SOURCE_MAX_BYTES = 20 * 1024 * 1024
export const DOCUMENT_IMAGE_TRANSFORMS_PER_DAY = 20
export const DOCUMENT_IMAGE_TRANSFORMS_PER_MONTH = 100

const CONVERSION_COUNTER_PREFIX = 'documents-image-transforms'
const DAY_COUNTER_TTL_SECONDS = 2 * 24 * 60 * 60
const MONTH_COUNTER_TTL_SECONDS = 32 * 24 * 60 * 60

interface ConversionCounters {
  day: number
  month: number
}

type DocumentImageMediaType = typeof DOCUMENT_IMAGE_MEDIA_TYPES[number]

const SAFE_FILE_ID_PATTERN = /^[A-Za-z0-9_-]+$/

export interface OwnedImageFile {
  id: string
  storageKey: string
  type: DocumentImageMediaType
  size: number
}

export interface ResolvedImageFiles {
  files: OwnedImageFile[]
  missingIds: string[]
}

export type LoadImageAssetsResult
  = | { ok: true, assets: RenderAssetInput[] }
    | { ok: false, code: 'asset_invalid' | 'image_conversion_unavailable' }

export function isDocumentImageMediaType(
  value: string,
): value is DocumentImageMediaType {
  return (DOCUMENT_IMAGE_MEDIA_TYPES as readonly string[]).includes(value)
}

function isDecodableFileId(fileId: string): boolean {
  if (!SAFE_FILE_ID_PATTERN.test(fileId)) {
    return false
  }

  try {
    const decoded = decodePublicId(fileId)

    return Number.isFinite(decoded) && decoded > 0
  } catch {
    return false
  }
}

export interface DocumentImageOptions {
  /** The space of the chat or document that uses the images. */
  spaceId: SpaceId
  allowGoogleContent?: boolean
  /**
   * Leaves out images a connector returned (`source: 'connector'`) and
   * files past their `expiresAt`. `view_images` sets it: a connector image
   * shown again would reach the model as the user's own file, without the
   * connector's taint.
   */
  ownFilesOnly?: boolean
}

/**
 * Looks up the image files a spec points at. Only files of `userId` with a
 * PNG, JPEG or WebP media type count (WebP is converted before a render);
 * everything else, including a file of another user or space, is reported as
 * missing so the caller cannot tell the cases apart.
 * A Google copy or a file with the derived mark counts only when
 * `allowGoogleContent` is true (a send that already holds Google data, or a
 * document that carries the mark itself), so a document made outside such a
 * send can never launder a marked image into an unmarked file.
 */
export async function resolveOwnedImageFiles(
  db: DbClient,
  userId: number,
  fileIds: readonly string[],
  options: DocumentImageOptions,
): Promise<ResolvedImageFiles> {
  const uniqueIds = [...new Set(fileIds)]
  const decodableIds = uniqueIds.filter(isDecodableFileId)
  const files: OwnedImageFile[] = []

  if (decodableIds.length > 0) {
    const rows = await db.select({
      id: schema.files.id,
      storageKey: schema.files.storageKey,
      type: schema.files.type,
      size: schema.files.size,
      externalSource: schema.files.externalSource,
      googleDerivedAt: schema.files.googleDerivedAt,
      source: schema.files.source,
      expiresAt: schema.files.expiresAt,
    })
      .from(schema.files)
      .where(and(
        eq(schema.files.userId, userId),
        isInSpace(schema.files, options.spaceId),
        inArray(schema.files.id, decodableIds),
      ))

    const now = Date.now()

    for (const row of rows) {
      if (!options.allowGoogleContent && isGoogleContentFile(row)) {
        continue
      }

      if (
        options.ownFilesOnly
        && (
          row.source === 'connector'
          || (row.expiresAt !== null && row.expiresAt.getTime() <= now)
        )
      ) {
        continue
      }

      if (isDocumentImageMediaType(row.type)) {
        files.push({
          id: row.id,
          storageKey: row.storageKey,
          type: row.type,
          size: row.size,
        })
      }
    }
  }

  const foundIds = new Set(files.map(file => file.id))

  return {
    files,
    missingIds: uniqueIds.filter(fileId => !foundIds.has(fileId)),
  }
}

function getConversionCounterKeys(userId: number) {
  const today = new Date().toISOString()

  return {
    day: `${CONVERSION_COUNTER_PREFIX}:${userId}:${today.slice(0, 10)}`,
    month: `${CONVERSION_COUNTER_PREFIX}:${userId}:${today.slice(0, 7)}`,
  }
}

function toCount(stored: string | null): number {
  const count = Number(stored ?? 0)

  return Number.isFinite(count) && count > 0 ? count : 0
}

async function readConversionCounters(
  userId: number,
): Promise<ConversionCounters> {
  const keys = getConversionCounterKeys(userId)

  try {
    const kv = useKV()

    return {
      day: toCount(await kv.get(keys.day)),
      month: toCount(await kv.get(keys.month)),
    }
  } catch (exception) {
    resolveServerLogger().set({
      attributes: {
        documents: {
          imageConversions: { counterReadFailed: true },
          imageConversionsError: exceptionMessage(exception),
        },
      },
    })

    return { day: 0, month: 0 }
  }
}

async function addConversionTransforms(
  userId: number,
  previous: ConversionCounters,
  added: number,
): Promise<void> {
  if (added === 0) {
    return
  }

  const keys = getConversionCounterKeys(userId)

  try {
    const kv = useKV()

    await kv.put(keys.day, String(previous.day + added), {
      expirationTtl: DAY_COUNTER_TTL_SECONDS,
    })
    await kv.put(keys.month, String(previous.month + added), {
      expirationTtl: MONTH_COUNTER_TTL_SECONDS,
    })
  } catch (exception) {
    resolveServerLogger().set({
      attributes: {
        documents: {
          imageConversions: { counterWriteFailed: true },
          imageConversionsError: exceptionMessage(exception),
        },
      },
    })
  }
}

function getTransformsLeft(
  counters: ConversionCounters,
  used: number,
): number {
  return Math.min(
    DOCUMENT_IMAGE_TRANSFORMS_PER_DAY - counters.day,
    DOCUMENT_IMAGE_TRANSFORMS_PER_MONTH - counters.month,
  ) - used
}

/**
 * Reads the bytes of owned images for a server render, one R2 read after
 * another. A PNG or JPEG within the renderer's limits goes as it is; a WebP,
 * or a PNG or JPEG over 5 MB or 10 megapixels, is converted first
 * (`convertImageForDocument`), one image at a time so only one source is in
 * memory. Image transforms per user (not images: a PNG fallback is two) are
 * capped at 20 a day and 100 a month, with two KV reads and two KV writes
 * per load, so one user cannot drain the shared monthly pool, which stays
 * the hard cap. A transform that ran counts even when its result is
 * unusable. A missing
 * file, a source over 20 MB, or a total over 20 MB after conversion fails as
 * `asset_invalid`; a conversion that cannot run (pool or a per-user cap spent,
 * binding error, still too large) fails as `image_conversion_unavailable`.
 */
export async function loadDocumentImageAssets(
  db: DbClient,
  userId: number,
  fileIds: readonly string[],
  options: DocumentImageOptions,
): Promise<LoadImageAssetsResult> {
  if (fileIds.length === 0) {
    return { ok: true, assets: [] }
  }

  const resolved = await resolveOwnedImageFiles(
    db,
    userId,
    fileIds,
    options,
  )
  const exceedsSourceCap = resolved.files.some((file) => {
    return file.size > DOCUMENT_IMAGE_SOURCE_MAX_BYTES
  })

  if (resolved.missingIds.length > 0 || exceedsSourceCap) {
    return { ok: false, code: 'asset_invalid' }
  }

  const logger = resolveServerLogger()
  const storage = useFileStorage()
  const assets: RenderAssetInput[] = []
  let totalBytes = 0
  let counters: ConversionCounters | null = null
  let converted = 0
  let transformsUsed = 0

  const fail = (
    code: 'asset_invalid' | 'image_conversion_unavailable',
    reason?: string,
  ): LoadImageAssetsResult => {
    logger.set({
      attributes: {
        documents: {
          images: {
            count: resolved.files.length,
            converted,
            transforms: transformsUsed,
            failed: reason,
          },
        },
      },
    })

    return { ok: false, code }
  }

  for (const file of resolved.files) {
    const object = await storage.get(file.storageKey)

    if (!object) {
      return fail('asset_invalid', 'missing-object')
    }

    let bytes: Uint8Array = new Uint8Array(await object.arrayBuffer())
    let mediaType: RenderAssetInput['mediaType'] = file.type

    if (!fitsDocumentRenderLimits(bytes, file.type)) {
      if (counters === null) {
        counters = await readConversionCounters(userId)
      }

      const transformsLeft = getTransformsLeft(counters, transformsUsed)

      if (transformsLeft < 1) {
        await addConversionTransforms(userId, counters, transformsUsed)

        return fail('image_conversion_unavailable', 'user-cap')
      }

      const conversion = await convertImageForDocument(
        bytes,
        file.type,
        Math.min(transformsLeft, 2),
      )

      transformsUsed += conversion.transforms

      if (!conversion.ok) {
        await addConversionTransforms(userId, counters, transformsUsed)

        return fail('image_conversion_unavailable', conversion.reason)
      }

      converted += 1
      bytes = conversion.image.bytes
      mediaType = conversion.image.mediaType
    }

    totalBytes += bytes.length

    if (totalBytes > DOCUMENT_IMAGES_MAX_TOTAL_BYTES) {
      if (counters !== null) {
        await addConversionTransforms(userId, counters, transformsUsed)
      }

      return fail('asset_invalid', 'total-bytes')
    }

    assets.push({ fileId: file.id, mediaType, bytes })
  }

  if (counters !== null) {
    await addConversionTransforms(userId, counters, transformsUsed)
  }

  if (converted > 0) {
    logger.set({
      attributes: {
        documents: {
          images: {
            count: resolved.files.length,
            converted,
            transforms: transformsUsed,
          },
        },
      },
    })
  }

  return { ok: true, assets }
}
