import type { CompanyProviderKind } from '#shared/utils/organization-sso'

/** Never holds the client secret, or that one is saved in some form. */
export interface CompanyProviderItem {
  issuer: string
  clientId: string
  kind: CompanyProviderKind
}

export interface OrganizationSsoPayload {
  redirectUrl: string
  /** Only people with an address on one of these can sign in. */
  activeDomains: string[]
  provider: CompanyProviderItem | null
}

export interface CompanySignInPayload {
  /**
   * False hides the page: no company has set this up, and organizations are
   * not open to everybody.
   */
  isAvailable: boolean
  /** The company of the signed-in person, by their confirmed address. */
  company: {
    providerId: string
    organizationName: string
    /** Connecting the account also makes the person a member. */
    willJoin: boolean
  } | null
}
