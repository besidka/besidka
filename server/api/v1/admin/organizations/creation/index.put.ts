import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { organizationCreationModeSchema } from '#shared/utils/features/admin-schemas'
import {
  readOrganizationCreation,
  setOrganizationCreationMode,
} from '~~/server/utils/admin/organization-creation'
import {
  createFeatureAdminWriteContext,
  throwInvalidAdminBody,
} from '~~/server/utils/features/admin-request'
import { requireAdmin } from '~~/server/utils/features/guards'

export default defineEventHandler(async (event) => {
  const adminContext = await requireAdmin(event)
  const context = await createFeatureAdminWriteContext(event, adminContext)
  const body = await readValidatedBody(
    event,
    organizationCreationModeSchema.safeParse,
  )

  if (body.error) {
    throwInvalidAdminBody(body.error.message)
  }

  await setOrganizationCreationMode(context, body.data.mode)

  return await readOrganizationCreation(useDb(), adminContext.config)
})
