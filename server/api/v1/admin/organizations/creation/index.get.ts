import { defineEventHandler } from 'nuxt/server'
import { readOrganizationCreation } from '~~/server/utils/admin/organization-creation'
import { logFeatureAdminRead } from '~~/server/utils/features/admin'
import { requireAdmin } from '~~/server/utils/features/guards'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

/** Who may create an organization. */
export default defineEventHandler(async (event) => {
  const adminContext = await requireAdmin(event)

  event.res.headers.set('Cache-Control', 'private, no-store')

  const creation = await readOrganizationCreation(
    useDb(),
    adminContext.config,
  )

  logFeatureAdminRead(
    useRequestLogger(event),
    'organization_creation',
    creation.people.length,
  )

  return creation
})
