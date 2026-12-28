import type { OrganizationGooglePayload } from '#shared/types/organization-google.d'
import { defineEventHandler } from 'nuxt/server'
import { toOrganizationGoogleMode } from '#shared/utils/organization-google'
import { buildGoogleRedirectUri } from '~~/server/utils/google/client'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  readOrganizationGoogle,
} from '~~/server/utils/organizations/google-status'
import { openOrganizationPolicy } from '~~/server/utils/organizations/policy-request'
import { resolveRequestPublicOrigin } from '~~/server/utils/request-public-origin'

/** The Google client of the organization, for owners and admins. */
export default defineEventHandler(
  async (event): Promise<OrganizationGooglePayload> => {
    const { organization, userId } = await openOrganizationPolicy(event)

    return await readOrganizationGoogle({
      db: useDb(),
      userId,
      organizationId: organization.id,
      logger: useRequestLogger(event),
      redirectUri: buildGoogleRedirectUri(
        resolveRequestPublicOrigin(event),
        toOrganizationGoogleMode(organization.id),
      ),
    })
  },
)
