import { createError } from 'evlog'
import { defineEventHandler, getValidatedQuery } from 'nuxt/server'
import { adminUsersListQuerySchema } from '#shared/utils/features/admin-schemas'
import { listAdminOrganizations } from '~~/server/utils/admin/organizations-queries'
import { logFeatureAdminRead } from '~~/server/utils/features/admin'
import { requireAdmin } from '~~/server/utils/features/guards'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  event.res.headers.set('Cache-Control', 'private, no-store')

  const query = await getValidatedQuery(
    event,
    adminUsersListQuerySchema.safeParse,
  )

  if (query.error) {
    throw createError({
      message: 'Invalid page or search',
      status: 400,
      why: 'admin_organizations_query_invalid',
    })
  }

  const list = await listAdminOrganizations(
    useDb(),
    { page: query.data.page, query: query.data.q },
  )

  logFeatureAdminRead(
    useRequestLogger(event),
    'organization_list',
    list.organizations.length,
    { page: list.page },
  )

  return list
})
