import type { OrganizationRole } from '#shared/utils/organizations'

export interface OrganizationSummary {
  id: string
  name: string
  slug: string
  logoUrl: string | null
  role: OrganizationRole
}

export interface ReceivedOrganizationInvitation {
  id: string
  organizationName: string
  logoUrl: string | null
  role: OrganizationRole
  inviterName: string
  inviterEmail: string
  expiresAt: string
}

export interface OrganizationsPayload {
  organizations: OrganizationSummary[]
  invitations: ReceivedOrganizationInvitation[]
  canUse: boolean
  canCreate: boolean
  isTwoFactorMissing: boolean
}

export interface OrganizationSeatsUsage {
  total: number
  members: number
  openInvitations: number
  left: number
}

export interface OrganizationDetail extends OrganizationSummary {
  /** False for a member who lost the feature: only the ways out work. */
  canUse: boolean
  isTwoFactorMissing: boolean
  /** Null for a member who does not manage the organization. */
  seats: OrganizationSeatsUsage | null
}

export interface OrganizationMemberItem {
  id: string
  name: string
  email: string
  role: OrganizationRole
  joinedAt: string
  isYou: boolean
}

export interface OrganizationMembersPayload {
  members: OrganizationMemberItem[]
  page: number
  pageSize: number
  total: number
}

/**
 * - `open`: the person can accept it.
 * - `expired`: the end date has passed.
 * - `blocked`: the sender can no longer invite people, so nobody can accept
 *   it until an owner or admin sends it again.
 */
export type OrganizationInvitationState = 'open' | 'expired' | 'blocked'

export interface OrganizationInvitationItem {
  id: string
  email: string
  role: OrganizationRole
  state: OrganizationInvitationState
  inviterName: string | null
  expiresAt: string
}

export interface OrganizationInvitationsPayload {
  invitations: OrganizationInvitationItem[]
}

/** The answer of `/api/auth/organization/invite-member`. */
export interface SentOrganizationInvitation {
  id: string
  email: string
  role: OrganizationRole
  expiresAt: string
  isEmailSent: boolean
}
