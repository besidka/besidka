import { defineEventHandler } from 'nuxt/server'
import { getAdminOrganizationDetail } from '~~/server/utils/admin/organizations-queries'
import {
  logFeatureAdminRead,
  throwAdminError,
} from '~~/server/utils/features/admin'
import { readAdminIdParam } from '~~/server/utils/features/admin-request'
import { requireAdmin } from '~~/server/utils/features/guards'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  event.res.headers.set('Cache-Control', 'private, no-store')

  const organizationId = readAdminIdParam(event)
  const detail = await getAdminOrganizationDetail(useDb(), organizationId)

  logFeatureAdminRead(
    useRequestLogger(event),
    'organization_detail',
    detail ? 1 : 0,
    { targetOrganizationId: organizationId },
  )

  if (!detail) {
    throwAdminError(404, 'Organization not found', 'organization_not_found')
  }

  return detail
})
