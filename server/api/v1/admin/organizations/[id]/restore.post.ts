import { defineEventHandler } from 'nuxt/server'
import { restoreOrganization } from '~~/server/utils/admin/organizations'
import {
  createFeatureAdminWriteContext,
  readAdminIdParam,
} from '~~/server/utils/features/admin-request'
import { requireAdmin } from '~~/server/utils/features/guards'

export default defineEventHandler(async (event) => {
  const adminContext = await requireAdmin(event)
  const context = await createFeatureAdminWriteContext(event, adminContext)

  return await restoreOrganization(
    context,
    useDb(),
    readAdminIdParam(event),
  )
})
