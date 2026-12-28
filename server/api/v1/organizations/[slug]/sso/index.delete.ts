import { defineEventHandler } from 'nuxt/server'
import {
  logOrganizationJoinChange,
  openDomainChange,
} from '~~/server/utils/organizations/join-request'
import {
  deleteCompanySignInOfOrganization,
} from '~~/server/utils/organizations/sso-store'

/** Ends the company sign-in. Everybody stays a member. */
export default defineEventHandler(async (event) => {
  const { organization, userId } = await openDomainChange(event)
  const db = useDb()

  await db.batch(deleteCompanySignInOfOrganization(db, organization.id))
  logOrganizationJoinChange(event, {
    action: 'company-sign-in-delete',
    userId,
    organizationId: organization.id,
  })

  return { success: true }
})
