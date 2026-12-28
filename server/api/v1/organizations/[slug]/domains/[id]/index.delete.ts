import { defineEventHandler } from 'nuxt/server'
import { deleteOrganizationDomain } from '~~/server/utils/organizations/domains'
import {
  logOrganizationJoinChange,
  openSavedDomainChange,
} from '~~/server/utils/organizations/join-request'

/** Closes the way in. Everybody who has joined stays a member. */
export default defineEventHandler(async (event) => {
  const { domain, organization, userId } = await openSavedDomainChange(event)

  await deleteOrganizationDomain(useDb(), organization.id, domain.id)
  logOrganizationJoinChange(event, {
    action: 'domain-delete',
    userId,
    organizationId: organization.id,
  }, { domain: domain.domain })

  return { success: true }
})
