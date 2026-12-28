import type { JoinableOrganization } from '#shared/types/organization-domains.d'
import type { OrganizationRole } from '#shared/utils/organizations'

export interface OrganizationSummary {
  id: string
  name: string
  slug: string
  logoUrl: string | null
  role: OrganizationRole
  /** The site admin closed it: only the ways out work. */
  isSuspended: boolean
}

export interface ReceivedOrganizationInvitation {
  id: string
  organizationId: string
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
  /** The organization that the work email of the person opens. */
  joinable: JoinableOrganization | null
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
  /**
   * False for a member who lost the feature, and while the organization is
   * suspended: only the ways out work.
   */
  canUse: boolean
  isTwoFactorMissing: boolean
  /** Null for a member who does not manage the organization. */
  seats: OrganizationSeatsUsage | null
  /** The monitoring service that gets the telemetry (BES-849), if any. */
  telemetryHost: string | null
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

/** Files of the shared projects, see `docs/organizations.md`. */
export interface OrganizationStorage {
  usedBytes: number
  totalBytes: number
  items: number
}

/** Totals only. Nobody but the author sees what is in a chat or a file. */
export interface OrganizationSpaceTotals {
  chats: number
  projects: number
  files: number
  filesBytes: number
}

/** Somebody who left the organization, and whose chats are still in it. */
export interface OrganizationFormerMember {
  userId: string
  name: string
  email: string
  chats: number
  projects: number
  files: number
  memoryEntries: number
}

export interface OrganizationSpacePayload {
  totals: OrganizationSpaceTotals
  /** Empty for an admin: only an owner can delete what is left. */
  formerMembers: OrganizationFormerMember[]
}

export interface OrganizationFormerMemberDeletion {
  /** More is left than one request deletes: send the request again. */
  hasMore: boolean
}
