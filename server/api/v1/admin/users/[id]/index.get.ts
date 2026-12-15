import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { requireAdmin } from '~~/server/utils/features/guards'
import { logFeatureAdminRead } from '~~/server/utils/features/admin'
import { readAdminIdParam } from '~~/server/utils/features/admin-request'
import { getAdminUserDetail } from '~~/server/utils/admin/users-queries'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

export default defineEventHandler(async (event) => {
  const adminContext = await requireAdmin(event)

  event.res.headers.set('Cache-Control', 'private, no-store')

  const userId = readAdminIdParam(event)
  const config = useRuntimeConfig()
  const detail = await getAdminUserDetail(useDb(), userId, {
    adminEmails: adminContext.config.adminEmails,
    hardMaxStorageBytes: Number(config.filesHardMaxStorageBytes)
      || Number.MAX_SAFE_INTEGER,
  })

  if (!detail) {
    throw createError({
      message: 'User not found',
      status: 404,
      why: 'unknown_user',
    })
  }

  logFeatureAdminRead(useRequestLogger(event), 'user_detail', 1, {
    targetUserId: userId,
  })

  return detail
})
