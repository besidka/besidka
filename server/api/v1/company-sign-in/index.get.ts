import type { CompanySignInPayload } from '#shared/types/organization-sso.d'
import { defineEventHandler } from 'nuxt/server'
import { readEmailDomain } from '#shared/utils/organization-domains'
import { loadOrganizationAccess } from '~~/server/utils/organizations/access'
import {
  canNewPersonUseOrganizations,
} from '~~/server/utils/organizations/new-person'
import {
  findCompanyProviderByDomain,
  hasAnyCompanyProvider,
} from '~~/server/utils/organizations/sso-store'

type Company = CompanySignInPayload['company']

/** The company that this person may connect, by their confirmed address. */
async function findCompanyOf(userId: number): Promise<Company> {
  const db = useDb()
  const { canUse, verifiedEmail } = await loadOrganizationAccess(db, userId)
  const domain = canUse && verifiedEmail
    ? readEmailDomain(verifiedEmail)
    : null
  const provider = domain
    ? await findCompanyProviderByDomain(db, domain)
    : null

  return provider
    ? {
      providerId: provider.providerId,
      organizationName: provider.organizationName,
    }
    : null
}

/**
 * Whether the page of company sign-in exists, and what the Security page
 * offers to the signed-in person. A guest learns nothing about a company.
 */
export default defineEventHandler(
  async (event): Promise<CompanySignInPayload> => {
    event.res.headers.set('Cache-Control', 'private, no-store')

    const db = useDb()
    const session = await useUserSession()

    return {
      isAvailable: await hasAnyCompanyProvider(db)
        || await canNewPersonUseOrganizations(db),
      company: session ? await findCompanyOf(Number(session.user.id)) : null,
    }
  },
)
