import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { adminOrganizationSeatsSchema } from '#shared/utils/features/admin-schemas'
import { setOrganizationSeats } from '~~/server/utils/admin/organizations'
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
    adminOrganizationSeatsSchema.safeParse,
  )

  if (body.error) {
    throwInvalidAdminBody(body.error.message)
  }

  return await setOrganizationSeats(
    context,
    useDb(),
    organizationId,
    body.data.seats,
  )
})
