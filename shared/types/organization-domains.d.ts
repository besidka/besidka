import type { OrganizationJoinMode } from '#shared/utils/organization-domains'

/**
 * - `unverified`: the record was never seen, or not for days. Nobody joins.
 * - `verified`: the last check saw the record.
 * - `missing`: the last check did not. People can join until `endsAt`.
 */
export type OrganizationDomainState = 'unverified' | 'verified' | 'missing'

export interface OrganizationDomainItem {
  id: string
  domain: string
  state: OrganizationDomainState
  joinMode: OrganizationJoinMode
  recordName: string
  recordValue: string
  /** The last time the record was seen. */
  provenAt: string | null
  endsAt: string | null
}

export interface OrganizationDomainsPayload {
  domains: OrganizationDomainItem[]
}

/** Somebody who asked to join and still has an address on the domain. */
export interface OrganizationJoinRequestItem {
  id: string
  name: string
  email: string
  requestedAt: string
}

export interface OrganizationJoinRequestsPayload {
  requests: OrganizationJoinRequestItem[]
}

/** The organization that the address of a person opens to them. */
export interface JoinableOrganization {
  organizationId: string
  organizationName: string
  logoUrl: string | null
  domain: string
  joinMode: OrganizationJoinMode
  requestState: 'none' | 'pending' | 'declined'
}

export interface OrganizationJoinResult {
  state: 'joined' | 'requested'
}
