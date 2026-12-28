import { defineEventHandler } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  deleteOrganizationLogo,
  enforceOrganizationLogoRateLimit,
} from '~~/server/utils/organizations/logo'
import {
  requireOrganizationChange,
} from '~~/server/utils/organizations/request'
import { reportAdminChange } from '~~/server/utils/organizations/telemetry/record'

export default defineEventHandler(async (event) => {
  const { organization, userId } = await requireOrganizationChange(event)
  const logger = useRequestLogger(event)

  await enforceOrganizationLogoRateLimit(userId)
  await deleteOrganizationLogo(organization, logger)

  logger.set({
    attributes: {
      organization: { action: 'logo-delete', organizationId: organization.id },
    },
  })
  reportAdminChange(event, {
    organizationId: organization.id,
    actorUserId: userId,
  }, 'logo-delete')

  return { logoUrl: null }
})
