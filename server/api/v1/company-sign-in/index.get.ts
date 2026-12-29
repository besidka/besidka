import type { CompanySignInPayload } from '#shared/types/organization-sso.d'
import { defineEventHandler } from 'nuxt/server'
import { readEmailDomain } from '#shared/utils/organization-domains'
import {
  getOrganizationRole,
  loadOrganizationAccess,
} from '~~/server/utils/organizations/access'
import {
  findOpenInvitation,
  isWayBackClosed,
} from '~~/server/utils/organizations/join'
import {
  canNewPersonUseOrganizations,
} from '~~/server/utils/organizations/new-person'
import {
  findCompanyProviderByDomain,
  hasAnyCompanyProvider,
} from '~~/server/utils/organizations/sso-store'

type Company = CompanySignInPayload['company']

/**
 * The same answer that `joinBySignIn` gives after the connection, except for
 * a free seat, so that the page can say it before.
 */
async function willJoinBySignIn(
  userId: number,
  email: string,
  organizationId: number,
): Promise<boolean> {
  const db = useDb()
  const address = email.toLowerCase()

  return await getOrganizationRole(db, userId, organizationId) === null
    && await findOpenInvitation(db, organizationId, address) === null
    && !await isWayBackClosed(db, organizationId, userId)
}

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

  if (!provider || !verifiedEmail) {
    return null
  }

  return {
    providerId: provider.providerId,
    organizationName: provider.organizationName,
    willJoin: await willJoinBySignIn(
      userId,
      verifiedEmail,
      provider.organizationId,
    ),
  }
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
