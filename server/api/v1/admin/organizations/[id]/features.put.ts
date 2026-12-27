import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { adminOrganizationFeatureSchema } from '#shared/utils/features/admin-schemas'
import { setOrganizationFeatureAllowed } from '~~/server/utils/admin/organizations'
import {
  createFeatureAdminWriteContext,
  readAdminIdParam,
  throwInvalidAdminBody,
} from '~~/server/utils/features/admin-request'
import { requireAdmin } from '~~/server/utils/features/guards'

export default defineEventHandler(async (event) => {
  const adminContext = await requireAdmin(event)
  const context = await createFeatureAdminWriteContext(event, adminContext)
  const organizationId = readAdminIdParam(event)
  const body = await readValidatedBody(
    event,
    adminOrganizationFeatureSchema.safeParse,
  )

  if (body.error) {
    throwInvalidAdminBody(body.error.message)
  }

  return await setOrganizationFeatureAllowed(
    context,
    useDb(),
    organizationId,
    body.data,
  )
})
