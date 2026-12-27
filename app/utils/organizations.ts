import type { JoinableOrganization } from '#shared/types/organization-domains.d'
import type { OrganizationSeatsUsage } from '#shared/types/organizations.d'
import type { ValidationRule } from '~/types/validation.d'
import type { OrganizationRole } from '#shared/utils/organizations'
import { normalizeDomainInput } from '#shared/utils/organization-domains'
import {
  ORGANIZATION_NAME_MAX_LENGTH,
  ORGANIZATION_ROLES,
  organizationNameSchema,
  organizationSlugSchema,
} from '#shared/utils/organizations'

export const ORGANIZATION_ROLE_LABELS: Record<OrganizationRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  member: 'Member',
}

/** Roles that a person with `role` can give. Only an owner makes owners. */
export function getAssignableOrganizationRoles(
  role: OrganizationRole,
): OrganizationRole[] {
  return ORGANIZATION_ROLES.filter((assignable) => {
    return role === 'owner' || assignable !== 'owner'
  })
}

export const organizationNameRules: ValidationRule[] = [
  {
    validate: value => organizationNameSchema.safeParse(value).success,
    message: 'Enter a name with up to '
      + `${ORGANIZATION_NAME_MAX_LENGTH} characters`,
  },
]

/** What is wrong with a slug, or an empty string. */
export function getOrganizationSlugError(slug: string): string {
  const result = organizationSlugSchema.safeParse(slug)

  return result.success ? '' : result.error.issues[0]!.message
}

/** The seats in one line, with the ones that open invitations hold. */
export function describeOrganizationSeats(
  seats: OrganizationSeatsUsage,
): string {
  const held = seats.openInvitations > 0
    ? `, ${seats.openInvitations} held by open invitations`
    : ''

  return `${seats.members} of ${seats.total} seats used${held}, `
    + `${seats.left} left`
}

/** The server also refuses public mail services, such as gmail.com. */
export const organizationDomainRules: ValidationRule[] = [
  {
    validate: value => normalizeDomainInput(String(value)) !== null,
    message: 'Enter a domain such as example.com',
  },
]

/** Where a person stands with the organization of their work email. */
export function describeJoinable(organization: JoinableOrganization): string {
  if (organization.requestState === 'pending') {
    return 'Your request waits for an owner or admin'
  }

  if (organization.requestState === 'declined') {
    return 'Your request was declined. Ask an owner or admin for an invitation'
  }

  return organization.joinMode === 'join'
    ? `Everybody with an address at ${organization.domain} can join`
    : `Everybody with an address at ${organization.domain} can ask to join`
}
