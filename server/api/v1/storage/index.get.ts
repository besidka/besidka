import type { StorageStats } from '#shared/types/files.d'
import {
  getEffectiveUserFilePolicy,
  getGlobalMonthlyTransformStats,
} from '~~/server/utils/files/file-governance'
import { getUserStorageBreakdown } from '~~/server/utils/storage/usage'
import {
  resolveServerLogger,
} from '~~/server/utils/files/logger'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { getFilePolicyCacheKey } from '~~/server/api/v1/files/policy.get'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import { defineEventHandler } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

const CACHE_TTL_SECONDS = 60

function getStorageCacheKey(userId: number): string {
  return `storage-stats:${userId}`
}

export default defineEventHandler(async (event): Promise<StorageStats> => {
  const logger = useRequestLogger(event)
  const session = await useUserSession()

  if (!session) {
    throw useUnauthorizedError()
  }

  const userId = parseInt(session.user.id)
  const kv = useKV()
  const cacheKey = getStorageCacheKey(userId)

  try {
    const cached = await kv.get<StorageStats>(cacheKey, 'json')

    if (cached?.breakdown && cached.globalTransformLimitMonth !== undefined) {
      return cached
    }
  } catch (exception) {
    logger.set({
      cache: {
        operation: 'read',
        key: cacheKey,
      },
      attributes: {
        cache: {
          error: exceptionMessage(exception),
        },
      },
    })
  }

  const [policy, breakdown, globalTransformStats] = await Promise.all([
    getEffectiveUserFilePolicy(userId),
    getUserStorageBreakdown(userId),
    getGlobalMonthlyTransformStats(),
  ])
  const total = policy.maxStorageBytes
  const used = breakdown.totalBytes

  const percentage = total > 0 ? Math.round((used / total) * 100) : 0

  const stats: StorageStats = {
    used,
    total,
    percentage,
    tier: policy.tier,
    maxStorageBytes: policy.maxStorageBytes,
    maxFilesPerMessage: policy.maxFilesPerMessage,
    maxMessageFilesBytes: policy.maxMessageFilesBytes,
    fileRetentionDays: policy.fileRetentionDays,
    imageTransformLimitTotal: policy.imageTransformLimitTotal,
    imageTransformUsedTotal: policy.imageTransformUsedTotal,
    globalTransformRemainingMonth: globalTransformStats.remaining,
    globalTransformLimitMonth: globalTransformStats.limit,
    breakdown,
  }

  try {
    await kv.put(cacheKey, JSON.stringify(stats), {
      expirationTtl: CACHE_TTL_SECONDS,
    })
  } catch (exception) {
    logger.set({
      cache: {
        operation: 'write',
        key: cacheKey,
      },
      attributes: {
        cache: {
          error: exceptionMessage(exception),
        },
      },
    })
  }

  return stats
})

export async function invalidateStorageCache(
  userId: number,
  logger?: LoggerLike,
): Promise<void> {
  const activeLogger = resolveServerLogger(logger)
  const storageCacheKey = getStorageCacheKey(userId)
  const filePolicyCacheKey = getFilePolicyCacheKey(userId)
  let kv: ReturnType<typeof useKV>

  try {
    kv = useKV()
  } catch (exception) {
    activeLogger.set({
      cache: {
        operation: 'invalidate',
        key: `${storageCacheKey},${filePolicyCacheKey}`,
      },
      attributes: {
        cache: {
          error: exceptionMessage(exception),
        },
      },
    })

    return
  }

  try {
    await kv.delete(storageCacheKey)
  } catch (exception) {
    activeLogger.set({
      cache: {
        operation: 'invalidate',
        key: storageCacheKey,
      },
      attributes: {
        cache: {
          error: exceptionMessage(exception),
        },
      },
    })
  }

  try {
    await kv.delete(filePolicyCacheKey)
  } catch (exception) {
    activeLogger.set({
      cache: {
        operation: 'invalidate',
        key: filePolicyCacheKey,
      },
      attributes: {
        cache: {
          error: exceptionMessage(exception),
        },
      },
    })
  }
}
