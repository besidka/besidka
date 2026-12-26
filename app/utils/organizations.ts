import type { OrganizationSeatsUsage } from '#shared/types/organizations.d'
import type { ValidationRule } from '~/types/validation.d'
import type { OrganizationRole } from '#shared/utils/organizations'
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
