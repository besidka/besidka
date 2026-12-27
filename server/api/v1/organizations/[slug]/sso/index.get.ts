import type { OrganizationSsoPayload } from '#shared/types/organization-sso.d'
import { defineEventHandler } from 'nuxt/server'
import {
  requireOrganizationManager,
} from '~~/server/utils/organizations/request'
import { readOrganizationSso } from '~~/server/utils/organizations/sso-payload'

/** Owners change the provider, admins see it. Nobody sees the secret. */
export default defineEventHandler(
  async (event): Promise<OrganizationSsoPayload> => {
    const { organization } = await requireOrganizationManager(event)

    return await readOrganizationSso(event, organization.id)
  },
)
