import { defineEventHandler } from 'nuxt/server'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  deleteOrganizationLogo,
  enforceOrganizationLogoRateLimit,
} from '~~/server/utils/organizations/logo'
import {
  requireOrganizationChange,
} from '~~/server/utils/organizations/request'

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

  return { logoUrl: null }
})
