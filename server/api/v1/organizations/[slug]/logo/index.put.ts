import { createError } from 'evlog'
import { defineEventHandler, getRequestHeader } from 'nuxt/server'
import { normalizeMediaType } from '#shared/utils/files'
import {
  ORGANIZATION_LOGO_MAX_BYTES,
  buildOrganizationLogoPath,
} from '#shared/utils/organizations'
import { isProfileAvatarMediaType } from '#shared/utils/profile-avatar'
import { readUploadBody } from '~~/server/utils/files/upload-request'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  createOrganizationLogoTooLargeError,
  enforceOrganizationLogoRateLimit,
  saveOrganizationLogo,
} from '~~/server/utils/organizations/logo'
import {
  requireOrganizationChange,
} from '~~/server/utils/organizations/request'
import { reportAdminChange } from '~~/server/utils/organizations/telemetry/record'

/** Sets the logo from the raw request body: the square that the user cut. */
export default defineEventHandler(async (event) => {
  const { organization, userId } = await requireOrganizationChange(event)

  await requireLegalConsent(userId)
  await enforceOrganizationLogoRateLimit(userId)

  const declaredType = normalizeMediaType(
    getRequestHeader(event, 'content-type') || '',
  )

  if (!declaredType || !isProfileAvatarMediaType(declaredType)) {
    throw createError({
      message: 'Choose a PNG, JPEG or WebP image',
      status: 415,
      why: 'Logos can be PNG, JPEG or WebP',
    })
  }

  const fileData = await readUploadBody(
    event.req.body,
    ORGANIZATION_LOGO_MAX_BYTES,
    { usedBytes: 0, totalBytes: ORGANIZATION_LOGO_MAX_BYTES },
    createOrganizationLogoTooLargeError,
  )
  const logger = useRequestLogger(event)
  const name = await saveOrganizationLogo(
    organization,
    { fileData, declaredType },
    logger,
  )

  logger.set({
    attributes: {
      organization: { action: 'logo-set', organizationId: organization.id },
    },
  })
  reportAdminChange(event, {
    organizationId: organization.id,
    actorUserId: userId,
  }, 'logo-set')

  return { logoUrl: buildOrganizationLogoPath(organization.slug, name) }
})
