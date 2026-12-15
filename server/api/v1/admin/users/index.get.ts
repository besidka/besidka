import { createError } from 'evlog'
import { defineEventHandler, getValidatedQuery } from 'nuxt/server'
import { adminUsersListQuerySchema } from '#shared/utils/features/admin-schemas'
import { requireAdmin } from '~~/server/utils/features/guards'
import { logFeatureAdminRead } from '~~/server/utils/features/admin'
import { listAdminUsers } from '~~/server/utils/admin/users-queries'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

export default defineEventHandler(async (event) => {
  const adminContext = await requireAdmin(event)

  event.res.headers.set('Cache-Control', 'private, no-store')

  const query = await getValidatedQuery(
    event,
    adminUsersListQuerySchema.safeParse,
  )

  if (query.error) {
    throw createError({
      message: 'Invalid page or search',
      status: 400,
      why: 'admin_users_query_invalid',
    })
  }

  const list = await listAdminUsers(
    useDb(),
    { page: query.data.page, query: query.data.q },
    adminContext.config,
  )

  logFeatureAdminRead(
    useRequestLogger(event),
    'user_list',
    list.users.length,
    { page: list.page },
  )

  return list
})
