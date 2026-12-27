import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import {
  isProfileAvatarMediaType,
  isProfileAvatarName,
} from '#shared/utils/profile-avatar'
import { applyResponseHeaders } from '~~/server/utils/http/apply-response-headers'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { getOrganizationLogoKey } from '~~/server/utils/organizations/logo-objects'
import { findOrganizationOfLogo } from '~~/server/utils/organizations/queries'
import {
  requireOrganizationRequester,
} from '~~/server/utils/organizations/request'

/**
 * Serves a logo. Every logo has a new random name, so the browser may keep it
 * for a year.
 */
export default defineEventHandler(async (event) => {
  const { userId, access } = await requireOrganizationRequester(event)
  const { slug = '', name = '' } = getDecodedRouterParams(event)
  const organizationId = isProfileAvatarName(name)
    ? await findOrganizationOfLogo(
      useDb(),
      {
        userId,
        verifiedEmail: access.canUse ? access.verifiedEmail : null,
      },
      { slug, name },
    )
    : null
  const logo = organizationId === null
    ? null
    : await useFileStorage().get(getOrganizationLogoKey(organizationId, name))
  const mediaType = logo?.httpMetadata?.contentType ?? ''

  if (!logo || !isProfileAvatarMediaType(mediaType)) {
    throw createError({ message: 'Logo not found', status: 404 })
  }

  applyResponseHeaders(event, {
    'Content-Type': mediaType,
    'Content-Length': logo.size.toString(),
    'Cache-Control': 'private, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': 'default-src \'none\'; sandbox',
    'Vary': 'Cookie',
  })

  return logo.body
})
