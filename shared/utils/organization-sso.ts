import { z } from 'zod'

/**
 * Sign-in through the identity provider of a company (BES-767). One
 * organization has at most one provider, and its id is made from the id of
 * the organization, so the redirect address is known before anything is
 * saved and never changes.
 */
export const COMPANY_SIGN_IN_PATH = '/signin/company'

/** What `lastLoginMethod` saves, because the provider id names no method. */
export const COMPANY_SIGN_IN_METHOD = 'company'

const PROVIDER_ID_PREFIX = 'org-'
const PROVIDER_ID_PATTERN = /^org-([1-9]\d{0,14})$/

export function buildCompanyProviderId(organizationId: number): string {
  return `${PROVIDER_ID_PREFIX}${organizationId}`
}

/** The organization of a company sign-in method, or null for any other. */
export function readCompanyOrganizationId(providerId: string): number | null {
  const match = PROVIDER_ID_PATTERN.exec(providerId)

  return match ? Number(match[1]) : null
}

export function buildCompanyCallbackPath(organizationId: number): string {
  return `/api/auth/sso/callback/${buildCompanyProviderId(organizationId)}`
}

export const GOOGLE_ISSUER = 'https://accounts.google.com'

const MICROSOFT_HOST = 'login.microsoftonline.com'
const OKTA_HOST_SUFFIXES = ['.okta.com', '.okta-emea.com', '.oktapreview.com']

export type CompanyProviderKind = 'google' | 'microsoft' | 'okta' | 'other'

export function readCompanyProviderKind(issuer: string): CompanyProviderKind {
  if (issuer === GOOGLE_ISSUER) {
    return 'google'
  }

  let hostname: string

  try {
    hostname = new URL(issuer).hostname
  } catch {
    return 'other'
  }

  if (hostname === MICROSOFT_HOST) {
    return 'microsoft'
  }

  return OKTA_HOST_SUFFIXES.some(suffix => hostname.endsWith(suffix))
    ? 'okta'
    : 'other'
}

export const COMPANY_ISSUER_MAX_LENGTH = 500
export const COMPANY_CREDENTIAL_MAX_LENGTH = 1000

export const companyProviderSchema = z.strictObject({
  issuer: z.string().trim().min(1).max(COMPANY_ISSUER_MAX_LENGTH),
  clientId: z.string().trim().min(1).max(COMPANY_CREDENTIAL_MAX_LENGTH),
  clientSecret: z.string().trim().min(1).max(COMPANY_CREDENTIAL_MAX_LENGTH),
})

export type CompanyProviderInput = z.infer<typeof companyProviderSchema>

/**
 * Why a company sign-in was refused. The code travels in the address of the
 * page that the person comes back to, so it never holds a name or an address.
 */
export const COMPANY_SIGN_IN_ERRORS = [
  'company_sign_in_unavailable',
  'company_address_not_allowed',
  'company_address_not_confirmed',
  'company_address_differs',
  'company_account_exists',
  'company_access_ended',
  'company_no_seats',
  'company_sign_in_failed',
] as const

export type CompanySignInError = typeof COMPANY_SIGN_IN_ERRORS[number]

export interface CompanySignInErrorText {
  title: string
  description: string
}

const ERROR_TEXTS: Record<CompanySignInError, CompanySignInErrorText> = {
  company_sign_in_unavailable: {
    title: 'Company sign-in is not available for you',
    description: 'Your company has not set it up in Besidka, or it does not '
      + 'work right now. Ask the person who runs your organization.',
  },
  company_address_not_allowed: {
    title: 'This address is not on a domain of your company',
    description: 'Your company account has an email address on a domain that '
      + 'your organization has not confirmed in Besidka.',
  },
  company_address_not_confirmed: {
    title: 'Your company account has no confirmed email address',
    description: 'Ask the administrator of your company accounts to confirm '
      + 'your address, then try again.',
  },
  company_address_differs: {
    title: 'The addresses do not match',
    description: 'Your company account has another email address than your '
      + 'Besidka account. Both must have the same confirmed address.',
  },
  company_account_exists: {
    title: 'You already have a Besidka account',
    description: 'Sign in the way you usually do or reset your password. '
      + 'Then connect your company account in Profile, Security.',
  },
  company_access_ended: {
    title: 'You are not in this organization any more',
    description: 'You can still use your Besidka account. Sign in another '
      + 'way, or use "Forgot password" to set a password. To come back, ask '
      + 'the organization for an invitation.',
  },
  company_no_seats: {
    title: 'No seats are left in your organization',
    description: 'Ask an owner or admin of the organization to make room for '
      + 'you, then try again.',
  },
  company_sign_in_failed: {
    title: 'Company sign-in did not work',
    description: 'Try again. If it keeps failing, ask the person who runs '
      + 'your organization to check the settings of company sign-in.',
  },
}

/** Better Auth's own codes for a local account that it will not link. */
const EXISTING_ACCOUNT_CODES = ['account not linked', 'account_not_linked']

export function isCompanySignInError(
  code: string,
): code is CompanySignInError {
  return (COMPANY_SIGN_IN_ERRORS as readonly string[]).includes(code)
}

/** The provider's own text is never shown: anybody can write that address. */
export function describeCompanySignInError(
  code: string,
): CompanySignInErrorText {
  if (EXISTING_ACCOUNT_CODES.includes(code)) {
    return ERROR_TEXTS.company_account_exists
  }

  return ERROR_TEXTS[isCompanySignInError(code)
    ? code
    : 'company_sign_in_failed']
}
