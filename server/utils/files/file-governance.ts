import { createError } from 'evlog'
import type { UIMessage } from 'ai'
import type { FilePolicy } from '#shared/types/files.d'
import { and, eq, lt, ne, sql } from 'drizzle-orm'
import { extractLocalFileStorageKey } from '#shared/utils/files'
import * as schema from '~~/server/db/schema'
import { userStorageUsedBytesSql } from '~~/server/utils/storage/usage'
import {
  isFileNotLinkedToKnowledgeSql,
} from '~~/server/utils/knowledge/linked-files'
import {
  isInReachableSpace,
  isLibraryFile,
} from '~~/server/utils/spaces/filters'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import { isHeldFileOpenTo } from '~~/server/utils/projects/access'

export function extractStorageKeyFromFileUrl(url: string): string | null {
  return extractLocalFileStorageKey(url)
}

const DEFAULT_STORAGE_BYTES = 20 * 1024 * 1024 // 20MB
const DEFAULT_MAX_FILES_PER_MESSAGE = 10
const DEFAULT_MAX_MESSAGE_FILES_BYTES = 1000 * 1024 * 1024 // 1GB
const DEFAULT_FILE_RETENTION_DAYS = 30
const DEFAULT_RETENTION_TIGHTENING_GRACE_DAYS = 7
const DEFAULT_IMAGE_TRANSFORM_LIMIT_TOTAL = 0
const DEFAULT_GLOBAL_TRANSFORM_LIMIT_MONTHLY = 1000
const STORAGE_KEY_LOOKUP_CHUNK_SIZE = 90
export const CARRIED_FILES_MAX_PREVIOUS_USER_MESSAGES = 3
export const CARRIED_FILES_MAX_COUNT = 8
export const CARRIED_FILES_MAX_BYTES = 5 * 1024 * 1024
export const CARRIED_TEXT_FILE_MAX_BYTES = 64 * 1024
export const REQUEST_FILES_MAX_BYTES = 10 * 1024 * 1024

export interface GlobalTransformStats {
  monthKey: string
  used: number
  limit: number
  remaining: number
}

interface StoragePolicyRow {
  tier: 'free' | 'vip'
  storage: number
  maxFilesPerMessage: number
  maxMessageFilesBytes: number
  fileRetentionDays: number | null
  imageTransformLimitTotal: number | null
  imageTransformUsedTotal: number
}

type TransformSlotPolicy = Pick<
  StoragePolicyRow,
  'imageTransformLimitTotal' | 'imageTransformUsedTotal'
>

const storagePolicyRowColumns = {
  tier: true,
  storage: true,
  maxFilesPerMessage: true,
  maxMessageFilesBytes: true,
  fileRetentionDays: true,
  imageTransformLimitTotal: true,
  imageTransformUsedTotal: true,
} as const

export interface TransformSlotReservation {
  reserved: boolean
  used: number
  limit: number | null
  reason?: 'disabled' | 'user-limit' | 'global-limit'
}

export interface OwnedFile {
  id: string
  storageKey: string
  size: number
  name?: string
  type?: string
  textStatus?: string | null
  textBytes?: number | null
  textVersion?: number | null
  textOmittedMedia?: number | null
  textOmittedCharts?: number | null
  source?: string | null
  externalSource?: string | null
  externalId?: string | null
  googleDerivedAt?: Date | null
}

export interface OwnedGeneratedImageFile {
  id: string
  storageKey: string
  name: string
  size: number
  type: string
  originProvider: string | null
  originModel: string | null
}

export function getCurrentMonthKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 7)
}

export async function getOrCreateStoragePolicyRow(
  userId: number,
  db: ReturnType<typeof useDb> = useDb(),
): Promise<StoragePolicyRow> {
  const existingRow = await db.query.storages.findFirst({
    where: { userId },
    columns: storagePolicyRowColumns,
  })

  if (existingRow) {
    return existingRow
  }

  const config = useRuntimeConfig().public
  const defaultMaxFilesPerMessage = config.maxFilesPerMessage
    || DEFAULT_MAX_FILES_PER_MESSAGE
  const defaultMaxMessageFilesBytes = config.maxMessageFilesBytes
    || DEFAULT_MAX_MESSAGE_FILES_BYTES

  const insertedRow = await db
    .insert(schema.storages)
    .values({
      userId,
      storage: DEFAULT_STORAGE_BYTES,
      tier: 'free',
      maxFilesPerMessage: defaultMaxFilesPerMessage,
      maxMessageFilesBytes: defaultMaxMessageFilesBytes,
      fileRetentionDays: DEFAULT_FILE_RETENTION_DAYS,
      imageTransformLimitTotal: DEFAULT_IMAGE_TRANSFORM_LIMIT_TOTAL,
      imageTransformUsedTotal: 0,
    })
    .onConflictDoNothing()
    .returning({
      tier: schema.storages.tier,
      storage: schema.storages.storage,
      maxFilesPerMessage: schema.storages.maxFilesPerMessage,
      maxMessageFilesBytes: schema.storages.maxMessageFilesBytes,
      fileRetentionDays: schema.storages.fileRetentionDays,
      imageTransformLimitTotal: schema.storages.imageTransformLimitTotal,
      imageTransformUsedTotal: schema.storages.imageTransformUsedTotal,
    })
    .get()

  if (insertedRow) {
    return insertedRow
  }

  const raceWinnerRow = await db.query.storages.findFirst({
    where: { userId },
    columns: storagePolicyRowColumns,
  })

  if (!raceWinnerRow) {
    throw createError({
      message: 'Failed to initialize user storage policy',
      status: 500,
    })
  }

  return raceWinnerRow
}

export function getEffectiveFilePolicy(
  policy: StoragePolicyRow,
): FilePolicy {
  const config = useRuntimeConfig()
  const hardMaxStorageBytes = config.filesHardMaxStorageBytes
    || Number.MAX_SAFE_INTEGER
  const maxStorageBytes = Math.min(policy.storage, hardMaxStorageBytes)
  const retentionDays = policy.fileRetentionDays ?? DEFAULT_FILE_RETENTION_DAYS

  return {
    tier: policy.tier,
    maxStorageBytes: Math.max(maxStorageBytes, 0),
    maxFilesPerMessage: Math.max(policy.maxFilesPerMessage, 0),
    maxMessageFilesBytes: Math.max(policy.maxMessageFilesBytes, 0),
    fileRetentionDays: policy.tier === 'vip'
      ? null
      : Math.max(retentionDays, 0),
    imageTransformLimitTotal: policy.imageTransformLimitTotal,
    imageTransformUsedTotal: policy.imageTransformUsedTotal,
  }
}

export async function getEffectiveUserFilePolicy(
  userId: number,
  db: ReturnType<typeof useDb> = useDb(),
): Promise<FilePolicy> {
  const row = await getOrCreateStoragePolicyRow(userId, db)

  return getEffectiveFilePolicy(row)
}

export async function getEffectiveRetentionDays(
  userId: number,
): Promise<number | null> {
  const policy = await getEffectiveUserFilePolicy(userId)

  return policy.fileRetentionDays
}

export async function getUserStorageUsageBytes(
  userId: number,
  db: ReturnType<typeof useDb> = useDb(),
): Promise<number> {
  const [row] = await db.all<{ used: number }>(
    sql`select ${userStorageUsedBytesSql(userId)} as used`,
  )

  return Number(row?.used ?? 0)
}

export interface RecomputeUserFileExpiryOptions {
  graceDays?: number
  now?: Date
}

export interface RecomputeUserFileExpiryResult {
  userId: number
  retentionDays: number | null
  graceDays: number
  totalFiles: number
  updatedFiles: number
}

export async function recomputeUserFileExpiry(
  userId: number,
  options: RecomputeUserFileExpiryOptions = {},
): Promise<RecomputeUserFileExpiryResult> {
  const db = useDb()
  const now = options.now || new Date()
  const graceDays = Math.max(
    options.graceDays ?? DEFAULT_RETENTION_TIGHTENING_GRACE_DAYS,
    0,
  )
  const retentionDays = await getEffectiveRetentionDays(userId)
  const files = await db.query.files.findMany({
    where: {
      userId,
      heldByProjectId: { isNull: true },
      source: { ne: 'avatar' },
      RAW: table => isFileNotLinkedToKnowledgeSql(table.id),
    },
    columns: {
      id: true,
      createdAt: true,
      expiresAt: true,
    },
  })

  if (files.length === 0) {
    return {
      userId,
      retentionDays,
      graceDays,
      totalFiles: 0,
      updatedFiles: 0,
    }
  }

  if (retentionDays === null) {
    const filesWithExpiry = files.filter((file) => {
      return file.expiresAt !== null
    })

    if (filesWithExpiry.length === 0) {
      return {
        userId,
        retentionDays,
        graceDays,
        totalFiles: files.length,
        updatedFiles: 0,
      }
    }

    await db
      .update(schema.files)
      .set({
        expiresAt: null,
      })
      .where(and(
        eq(schema.files.userId, userId),
        ne(schema.files.source, 'avatar'),
        isFileNotLinkedToKnowledgeSql(schema.files.id),
        isLibraryFile(),
      ))
      .run()

    return {
      userId,
      retentionDays,
      graceDays,
      totalFiles: files.length,
      updatedFiles: filesWithExpiry.length,
    }
  }

  const minimumExpiry = addDays(now, graceDays)
  let updatedFiles = 0

  for (const file of files) {
    const baseExpiry = addDays(file.createdAt, retentionDays)
    const nextExpiry = baseExpiry < minimumExpiry
      ? minimumExpiry
      : baseExpiry
    const currentExpiryMs = file.expiresAt
      ? file.expiresAt.getTime()
      : null

    if (currentExpiryMs === nextExpiry.getTime()) {
      continue
    }

    await db
      .update(schema.files)
      .set({
        expiresAt: nextExpiry,
      })
      .where(and(
        eq(schema.files.id, file.id),
        eq(schema.files.userId, userId),
      ))
      .run()

    updatedFiles++
  }

  return {
    userId,
    retentionDays,
    graceDays,
    totalFiles: files.length,
    updatedFiles,
  }
}

export async function getGlobalMonthlyTransformStats(
  db: ReturnType<typeof useDb> = useDb(),
): Promise<GlobalTransformStats> {
  const monthKey = getCurrentMonthKey()
  const limit = getGlobalMonthlyTransformLimit()
  const existingRow = await db.query.imageTransformUsageMonthly.findFirst({
    where: { monthKey },
    columns: {
      monthKey: true,
      transformsUsed: true,
      transformsLimit: true,
    },
  })

  if (existingRow && existingRow.transformsLimit === limit) {
    return {
      monthKey: existingRow.monthKey,
      used: existingRow.transformsUsed,
      limit: existingRow.transformsLimit,
      remaining: Math.max(
        existingRow.transformsLimit - existingRow.transformsUsed,
        0,
      ),
    }
  }

  await db
    .insert(schema.imageTransformUsageMonthly)
    .values({
      monthKey,
      transformsLimit: limit,
    })
    .onConflictDoNothing()
    .run()

  await db
    .update(schema.imageTransformUsageMonthly)
    .set({
      transformsLimit: limit,
    })
    .where(eq(schema.imageTransformUsageMonthly.monthKey, monthKey))
    .run()

  const row = await db.query.imageTransformUsageMonthly.findFirst({
    where: { monthKey },
    columns: {
      monthKey: true,
      transformsUsed: true,
      transformsLimit: true,
    },
  })

  if (!row) {
    return {
      monthKey,
      used: 0,
      limit,
      remaining: limit,
    }
  }

  return {
    monthKey: row.monthKey,
    used: row.transformsUsed,
    limit: row.transformsLimit,
    remaining: Math.max(row.transformsLimit - row.transformsUsed, 0),
  }
}

export async function reserveImageTransformSlots(
  userId: number,
  policy?: TransformSlotPolicy,
): Promise<TransformSlotReservation> {
  const effectivePolicy = policy
    || await getOrCreateStoragePolicyRow(userId)

  if (
    effectivePolicy.imageTransformLimitTotal !== null
    && effectivePolicy.imageTransformLimitTotal <= 0
  ) {
    return {
      reserved: false,
      used: effectivePolicy.imageTransformUsedTotal,
      limit: effectivePolicy.imageTransformLimitTotal,
      reason: 'disabled',
    }
  }

  const userReservation = await reserveUserTransformSlot(
    userId,
    effectivePolicy,
  )

  if (!userReservation.reserved) {
    return userReservation
  }

  const globalReservation = await reserveGlobalTransformSlot()

  if (!globalReservation.reserved) {
    await releaseUserTransformSlot(userId)

    return {
      reserved: false,
      used: userReservation.used,
      limit: userReservation.limit,
      reason: 'global-limit',
    }
  }

  return userReservation
}

export async function releaseImageTransformSlots(
  userId: number,
): Promise<void> {
  await releaseUserTransformSlot(userId)
  await releaseGlobalTransformSlot()
}

export async function validateMessageFilePolicy(
  userId: number,
  organizationId: SpaceId,
  parts: UIMessage['parts'],
): Promise<void> {
  if (!parts || parts.length === 0) {
    return
  }

  const fileParts = parts.filter(part => part.type === 'file')

  if (fileParts.length === 0) {
    return
  }

  const policy = await getEffectiveUserFilePolicy(userId)

  if (fileParts.length > policy.maxFilesPerMessage) {
    throw createError({
      message: `You can attach a maximum of ${policy.maxFilesPerMessage} files per message`,
      status: 400,
    })
  }

  const storageKeys = fileParts.map((part) => {
    const storageKey = extractStorageKeyFromFileUrl(part.url)

    if (!storageKey) {
      throw createError({
        message: 'Invalid attached file URL',
        status: 400,
      })
    }

    return storageKey
  })

  const uniqueStorageKeys = Array.from(new Set(storageKeys))
  const files = await useDb().query.files.findMany({
    where: {
      userId,
      storageKey: { in: uniqueStorageKeys },
      RAW: isInReachableSpace,
    },
    columns: {
      storageKey: true,
      size: true,
      organizationId: true,
    },
  })

  if (files.some(file => file.organizationId !== organizationId)) {
    throw createError({
      message: 'A file of another space cannot be attached here',
      status: 400,
      why: 'Files stay in the space where they were added.',
      fix: 'Switch to that space, or upload the file here.',
    })
  }

  const sizeMap = new Map<string, number>()

  for (const file of files) {
    sizeMap.set(file.storageKey, file.size)
  }

  const totalFilesSize = storageKeys.reduce((size, storageKey) => {
    return size + (sizeMap.get(storageKey) || 0)
  }, 0)

  if (totalFilesSize > policy.maxMessageFilesBytes) {
    throw createError({
      message: 'Attached files exceed the maximum total size per message',
      status: 400,
    })
  }
}

export interface OwnedFilesOptions {
  /**
   * Also the files that a project of an organization holds, while the person
   * can open the project (BES-823). For what goes to a model, never for a
   * public link of a chat.
   */
  withProjectFiles?: boolean
}

export async function getOwnedFilesByStorageKeys(
  userId: number,
  storageKeys: string[],
  options: OwnedFilesOptions = {},
) {
  const map = new Map<string, OwnedFile>()

  if (storageKeys.length === 0) {
    return map
  }

  const uniqueStorageKeys = Array.from(new Set(storageKeys))
  const db = useDb()

  for (
    let offset = 0;
    offset < uniqueStorageKeys.length;
    offset += STORAGE_KEY_LOOKUP_CHUNK_SIZE
  ) {
    const files = await db.query.files.findMany({
      where: {
        storageKey: {
          in: uniqueStorageKeys.slice(
            offset,
            offset + STORAGE_KEY_LOOKUP_CHUNK_SIZE,
          ),
        },
        RAW: (table) => {
          const isOwn = sql`(${table.userId} = ${userId}
            and ${isInReachableSpace(table)})`

          return options.withProjectFiles
            ? sql`(${isOwn} or ${isHeldFileOpenTo(table, userId)})`
            : isOwn
        },
      },
      columns: {
        id: true,
        storageKey: true,
        size: true,
        name: true,
        type: true,
        textStatus: true,
        textBytes: true,
        textVersion: true,
        textOmittedMedia: true,
        textOmittedCharts: true,
        source: true,
        externalSource: true,
        externalId: true,
        googleDerivedAt: true,
      },
    })

    for (const file of files) {
      map.set(file.storageKey, file)
    }
  }

  return map
}

export async function getOwnedGeneratedImageFilesByStorageKeys(
  userId: number,
  storageKeys: string[],
): Promise<Map<string, OwnedGeneratedImageFile>> {
  if (storageKeys.length === 0) {
    return new Map<string, OwnedGeneratedImageFile>()
  }

  const uniqueStorageKeys = Array.from(new Set(storageKeys))
  const files = await useDb().query.files.findMany({
    where: {
      userId,
      source: 'assistant',
      storageKey: { in: uniqueStorageKeys },
      RAW: isInReachableSpace,
    },
    columns: {
      id: true,
      storageKey: true,
      name: true,
      size: true,
      type: true,
      originProvider: true,
      originModel: true,
    },
  })

  const map = new Map<string, OwnedGeneratedImageFile>()

  for (const file of files) {
    map.set(file.storageKey, file)
  }

  return map
}

async function reserveUserTransformSlot(
  userId: number,
  policy: TransformSlotPolicy,
): Promise<TransformSlotReservation> {
  const db = useDb()
  const userLimit = policy.imageTransformLimitTotal
  let reserved

  if (userLimit === null) {
    reserved = await db
      .update(schema.storages)
      .set({
        imageTransformUsedTotal: sql`${schema.storages.imageTransformUsedTotal} + 1`,
      })
      .where(eq(schema.storages.userId, userId))
      .returning({
        used: schema.storages.imageTransformUsedTotal,
        limit: schema.storages.imageTransformLimitTotal,
      })
      .get()
  } else {
    reserved = await db
      .update(schema.storages)
      .set({
        imageTransformUsedTotal: sql`${schema.storages.imageTransformUsedTotal} + 1`,
      })
      .where(and(
        eq(schema.storages.userId, userId),
        lt(
          schema.storages.imageTransformUsedTotal,
          schema.storages.imageTransformLimitTotal,
        ),
      ))
      .returning({
        used: schema.storages.imageTransformUsedTotal,
        limit: schema.storages.imageTransformLimitTotal,
      })
      .get()
  }

  if (!reserved) {
    return {
      reserved: false,
      used: policy.imageTransformUsedTotal,
      limit: userLimit,
      reason: 'user-limit',
    }
  }

  return {
    reserved: true,
    used: reserved.used,
    limit: reserved.limit,
  }
}

async function releaseUserTransformSlot(userId: number): Promise<void> {
  await useDb()
    .update(schema.storages)
    .set({
      imageTransformUsedTotal: sql`
        case
          when ${schema.storages.imageTransformUsedTotal} > 0
            then ${schema.storages.imageTransformUsedTotal} - 1
          else 0
        end
      `,
    })
    .where(eq(schema.storages.userId, userId))
    .run()
}

export async function reserveGlobalTransformSlot(
): Promise<TransformSlotReservation> {
  const db = useDb()
  const monthKey = getCurrentMonthKey()
  const limit = getGlobalMonthlyTransformLimit()

  await db
    .insert(schema.imageTransformUsageMonthly)
    .values({
      monthKey,
      transformsLimit: limit,
    })
    .onConflictDoNothing()
    .run()

  const reserved = await db
    .update(schema.imageTransformUsageMonthly)
    .set({
      transformsUsed: sql`${schema.imageTransformUsageMonthly.transformsUsed} + 1`,
      transformsLimit: limit,
    })
    .where(and(
      eq(schema.imageTransformUsageMonthly.monthKey, monthKey),
      lt(
        schema.imageTransformUsageMonthly.transformsUsed,
        schema.imageTransformUsageMonthly.transformsLimit,
      ),
    ))
    .returning({
      used: schema.imageTransformUsageMonthly.transformsUsed,
      limit: schema.imageTransformUsageMonthly.transformsLimit,
    })
    .get()

  if (!reserved) {
    const current = await db.query.imageTransformUsageMonthly.findFirst({
      where: { monthKey },
      columns: {
        transformsUsed: true,
        transformsLimit: true,
      },
    })

    return {
      reserved: false,
      used: current?.transformsUsed ?? 0,
      limit: current?.transformsLimit ?? limit,
      reason: 'global-limit',
    }
  }

  return {
    reserved: true,
    used: reserved.used,
    limit: reserved.limit,
  }
}

export async function releaseGlobalTransformSlot(): Promise<void> {
  const monthKey = getCurrentMonthKey()
  const limit = getGlobalMonthlyTransformLimit()

  await useDb()
    .update(schema.imageTransformUsageMonthly)
    .set({
      transformsUsed: sql`
        case
          when ${schema.imageTransformUsageMonthly.transformsUsed} > 0
            then ${schema.imageTransformUsageMonthly.transformsUsed} - 1
          else 0
        end
      `,
      transformsLimit: limit,
    })
    .where(eq(schema.imageTransformUsageMonthly.monthKey, monthKey))
    .run()
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000)
}

function getGlobalMonthlyTransformLimit(): number {
  return useRuntimeConfig().filesGlobalTransformLimitMonthly
    ?? DEFAULT_GLOBAL_TRANSFORM_LIMIT_MONTHLY
}
