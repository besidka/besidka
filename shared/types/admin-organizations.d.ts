import type { OrganizationStorage } from '#shared/types/organizations.d'
import type { OrganizationCreationMode } from '#shared/utils/features/admin-schemas'
import type { OrganizationFeatureGroupKey } from '#shared/utils/organization-features'
import type { OrganizationRole } from '#shared/utils/organizations'

/**
 * What the site admin sees of an organization (BES-764): never a chat, a
 * file name, a key or the list of its members.
 */
export interface AdminOrganizationOwner {
  id: number
  name: string
  email: string
}

export interface AdminOrganizationSummary {
  id: number
  name: string
  slug: string
  createdDay: string
  isSuspended: boolean
  /** The number that counts now, the default included. */
  seats: number
  members: number
  /** The first owners. `ownersTotal` counts all of them. */
  owners: AdminOrganizationOwner[]
  ownersTotal: number
}

export interface AdminOrganizationList {
  page: number
  pageSize: number
  pageCount: number
  total: number
  organizations: AdminOrganizationSummary[]
}

export interface AdminOrganizationDetail extends AdminOrganizationSummary {
  isDefaultSeats: boolean
  /** What the files of its shared projects take, and the limit. */
  storage: OrganizationStorage
  isDefaultStorage: boolean
  suspendedDay: string | null
  membersByRole: Record<OrganizationRole, number>
  openInvitations: number
  /** What the site admin does not let this organization use. */
  blockedFeatures: OrganizationFeatureGroupKey[]
}

export interface AdminOrganizationCreator {
  grantId: number
  userId: number
  /** Null for an account that was deleted. */
  name: string | null
  email: string | null
}

export interface AdminOrganizationCreation {
  /** `custom` is a rule made on the Features page. */
  mode: OrganizationCreationMode | 'custom'
  people: AdminOrganizationCreator[]
}
