import type { GenericEndpointContext } from 'better-auth'
import type { CompanySignInError } from '#shared/utils/organization-sso'
import type {
  CompanyProvider,
} from '~~/server/utils/organizations/sso-store'
import { APIError, getOAuthState, getSessionFromCtx } from 'better-auth/api'
import { z } from 'zod'
import { resolveSafeNextPath } from '#shared/utils/auth-redirect'
import { readEmailDomain } from '#shared/utils/organization-domains'
import {
  COMPANY_SIGN_IN_PATH,
  GOOGLE_ISSUER,
  describeCompanySignInError,
  readCompanyOrganizationId,
} from '#shared/utils/organization-sso'
import {
  buildOrganizationInvitationPath,
} from '#shared/utils/organizations'
import {
  getOrganizationRole,
  loadOrganizationAccess,
} from '~~/server/utils/organizations/access'
import {
  canNewPersonUseOrganizations,
} from '~~/server/utils/organizations/new-person'
import {
  findOpenInvitation,
  isOrganizationFull,
  isWayBackClosed,
} from '~~/server/utils/organizations/join'
import {
  findCompanyProviderByDomain,
  findCompanyProviderForDomain,
  listActiveDomainNames,
  syncCompanyProviderDomains,
} from '~~/server/utils/organizations/sso-store'

/**
 * Who may sign in through the identity provider of a company (BES-767). The
 * plugin proves that the provider said something. This file decides what the
 * provider may say: only about addresses on a domain that its organization
 * has proven, and never about an account that its owner did not connect.
 */

type DbClient = ReturnType<typeof useDb>

export const COMPANY_START_PATH = '/sign-in/sso'
export const COMPANY_CALLBACK_PREFIX = '/sso/callback/'

/** The limit of OpenID Connect for the id of a person. */
const SUBJECT_MAX_LENGTH = 255
const LINK_USER_KEY = 'companyLinkUserId'
const DEFAULT_LANDING_PATH = '/chats/new'
const LINKED_PATH = '/profile/security?linked=company'
const LINK_ERROR_PATH = '/profile/security'

export function createCompanySignInRefusal(code: CompanySignInError) {
  return new APIError('FORBIDDEN', {
    code,
    message: describeCompanySignInError(code).title,
  })
}

/**
 * `oauth_query` is for the plugin that lets other apps connect to Besidka. It
 * checks the signature itself and goes on with the app after the sign-in.
 */
const startSchema = z.strictObject({
  email: z.email().max(254).optional(),
  callbackURL: z.string().max(200).optional(),
  oauth_query: z.string().max(8000).optional(),
})

export interface CompanySignInStart {
  body: Record<string, unknown>
  /** Set by the server into the sign-in state, where no client can write. */
  serverContext: Record<string, unknown>
}

interface StartRequest {
  body: unknown
  session: { userId: number, email: string, isEmailVerified: boolean } | null
}

/**
 * Turns the request of the page into the only one that the plugin gets: an
 * exact provider and Besidka's own pages. Somebody who is signed in connects
 * a company account to this account, with its own address, and cannot sign in
 * as somebody else by accident.
 */
export async function prepareCompanySignIn(
  db: DbClient,
  request: StartRequest,
): Promise<CompanySignInStart> {
  const input = startSchema.safeParse(request.body ?? {})

  if (!input.success) {
    throw new APIError('BAD_REQUEST', {
      message: 'Enter your work email address',
      code: 'INVALID_COMPANY_SIGN_IN',
    })
  }

  const { session } = request
  const address = session
    ? session.isEmailVerified ? session.email : ''
    : input.data.email ?? ''
  const email = address.trim().toLowerCase()
  const domain = readEmailDomain(email)
  const provider = domain
    ? await findCompanyProviderByDomain(db, domain)
    : null

  if (!domain || !provider) {
    throw createCompanySignInRefusal('company_sign_in_unavailable')
  }

  await syncCompanyProviderDomains(db, provider.providerId)

  const invitationId = await findOpenInvitation(
    db,
    provider.organizationId,
    email,
  )
  const landingPath = invitationId === null
    ? resolveSafeNextPath(input.data.callbackURL) ?? DEFAULT_LANDING_PATH
    : buildOrganizationInvitationPath(invitationId)

  return {
    body: {
      providerId: provider.providerId,
      providerType: 'oidc',
      callbackURL: session ? LINKED_PATH : landingPath,
      errorCallbackURL: session ? LINK_ERROR_PATH : COMPANY_SIGN_IN_PATH,
      loginHint: email,
      ...(provider.issuer === GOOGLE_ISSUER
        ? { additionalParams: { hd: domain } }
        : {}),
    },
    serverContext: session ? { [LINK_USER_KEY]: String(session.userId) } : {},
  }
}

/**
 * Whether the provider vouches for the address. Many providers send no
 * `email_verified`, Microsoft among them, and there the company itself gives
 * out the addresses. Google serves every company from one issuer, so its
 * token must also name the company. That name can be the main domain of a
 * company with several, so any active domain of the organization counts.
 */
async function isAddressConfirmed(
  db: DbClient,
  provider: CompanyProvider,
  profile: Record<string, unknown>,
): Promise<boolean> {
  const verified = profile.email_verified

  if (provider.issuer !== GOOGLE_ISSUER) {
    return verified === undefined || verified === true || verified === 'true'
  }

  if ((verified !== true && verified !== 'true')
    || typeof profile.hd !== 'string') {
    return false
  }

  const domains = await listActiveDomainNames(db, provider.organizationId)

  return domains.includes(profile.hd.toLowerCase())
}

async function readLinkUserId(): Promise<number | null> {
  const state = await getOAuthState()
  const userId = state?.serverContext?.[LINK_USER_KEY]

  return typeof userId === 'string' ? Number(userId) : null
}

/** The person who started to connect is still here, in the same browser. */
async function isLinkConfirmed(
  context: GenericEndpointContext,
  userId: number,
): Promise<boolean> {
  const session = await getSessionFromCtx(context, {
    disableCookieCache: true,
  })

  return session !== null && Number(session.user.id) === userId
}

async function findNewMemberProblem(
  db: DbClient,
  provider: CompanyProvider,
  email: string,
): Promise<CompanySignInError | null> {
  return await isOrganizationFull(db, provider.organizationId, email)
    ? 'company_no_seats'
    : null
}

interface CompanyUserInfo {
  user: { id?: string | number, email?: string }
  source: {
    action: 'create-user' | 'link-account' | 'sign-in'
    sso: { providerId: string, profile?: Record<string, unknown> }
  }
}

async function findExistingPersonProblem(
  db: DbClient,
  provider: CompanyProvider,
  person: { userId: number, email: string },
  info: { action: 'link-account' | 'sign-in', linkUserId: number | null },
  context: GenericEndpointContext,
): Promise<CompanySignInError | null> {
  const { organizationId } = provider
  const { email, userId } = person
  const { action, linkUserId } = info

  if (linkUserId !== null && linkUserId !== userId) {
    return 'company_address_differs'
  }

  const isMember = await getOrganizationRole(db, userId, organizationId)
    !== null
  const hasInvitation = isMember
    || await findOpenInvitation(db, organizationId, email) !== null

  if (
    !hasInvitation
    && await isWayBackClosed(db, organizationId, userId)
  ) {
    return 'company_access_ended'
  }

  if (action === 'sign-in' && !hasInvitation) {
    return 'company_access_ended'
  }

  if (
    action === 'link-account'
    && (linkUserId === null || !await isLinkConfirmed(context, userId))
  ) {
    return 'company_account_exists'
  }

  if (!(await loadOrganizationAccess(db, userId)).canUse) {
    return 'company_sign_in_unavailable'
  }

  return isMember ? null : await findNewMemberProblem(db, provider, email)
}

/**
 * Runs before the plugin creates, links or signs in anybody. It reads
 * everything again from the database, because the provider, the domain or the
 * membership may have changed while the person was at the provider.
 */
export async function findCompanySignInProblem(
  db: DbClient,
  { user, source }: CompanyUserInfo,
  context: GenericEndpointContext,
): Promise<CompanySignInError | null> {
  const organizationId = readCompanyOrganizationId(source.sso.providerId)
  const email = user.email?.toLowerCase() ?? ''
  const domain = z.email().safeParse(email).success
    ? readEmailDomain(email)
    : null

  if (organizationId === null) {
    return 'company_sign_in_unavailable'
  }

  const provider = domain
    ? await findCompanyProviderForDomain(db, organizationId, domain)
    : null

  if (!domain || !provider) {
    return 'company_address_not_allowed'
  }

  const subject = source.sso.profile?.sub

  if (typeof subject === 'string' && subject.length > SUBJECT_MAX_LENGTH) {
    return 'company_sign_in_failed'
  }

  if (!await isAddressConfirmed(db, provider, source.sso.profile ?? {})) {
    return 'company_address_not_confirmed'
  }

  const linkUserId = await readLinkUserId()

  if (source.action !== 'create-user') {
    return await findExistingPersonProblem(
      db,
      provider,
      { userId: Number(user.id), email },
      { action: source.action, linkUserId },
      context,
    )
  }

  if (linkUserId !== null) {
    return 'company_address_differs'
  }

  if (!await canNewPersonUseOrganizations(db)) {
    return 'company_sign_in_unavailable'
  }

  return await findNewMemberProblem(db, provider, email)
}
