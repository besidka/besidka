import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { organizationCreatorSchema } from '#shared/utils/features/admin-schemas'
import {
  addOrganizationCreator,
  readOrganizationCreation,
} from '~~/server/utils/admin/organization-creation'
import {
  createFeatureAdminWriteContext,
  throwInvalidAdminBody,
} from '~~/server/utils/features/admin-request'
import { requireAdmin } from '~~/server/utils/features/guards'

/** Lets one more person create organizations. */
export default defineEventHandler(async (event) => {
  const adminContext = await requireAdmin(event)
  const context = await createFeatureAdminWriteContext(event, adminContext)
  const body = await readValidatedBody(
    event,
    organizationCreatorSchema.safeParse,
  )

  if (body.error) {
    throwInvalidAdminBody(body.error.message)
  }

  const db = useDb()

  await addOrganizationCreator(
    context,
    db,
    adminContext.config,
    body.data.userId,
  )

  return await readOrganizationCreation(db, adminContext.config)
})
