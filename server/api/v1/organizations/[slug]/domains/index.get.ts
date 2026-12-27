import type {
  OrganizationDomainsPayload,
} from '#shared/types/organization-domains.d'
import { defineEventHandler } from 'nuxt/server'
import {
  listOrganizationDomains,
  toOrganizationDomainItem,
} from '~~/server/utils/organizations/domains'
import {
  requireOrganizationManager,
} from '~~/server/utils/organizations/request'

/** Owners change the domains, admins see them. */
export default defineEventHandler(
  async (event): Promise<OrganizationDomainsPayload> => {
    const { organization } = await requireOrganizationManager(event)
    const rows = await listOrganizationDomains(useDb(), organization.id)

    return { domains: rows.map(row => toOrganizationDomainItem(row)) }
  },
)
