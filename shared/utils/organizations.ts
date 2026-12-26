import { z } from 'zod'

export const ORGANIZATION_ROLES = ['owner', 'admin', 'member'] as const

export type OrganizationRole = typeof ORGANIZATION_ROLES[number]

export const ORGANIZATION_MANAGER_ROLES = [
  'owner',
  'admin',
] as const satisfies readonly OrganizationRole[]

export const ORGANIZATIONS_FLAG = 'organizations'
export const ORGANIZATIONS_CREATE_FLAG = 'organizations.create'

/** Seats of an organization whose number the site admin has not set. */
export const DEFAULT_ORGANIZATION_SEATS = 10

export const ORGANIZATION_INVITATION_TTL_SECONDS = 7 * 24 * 60 * 60

export const ORGANIZATION_NAME_MAX_LENGTH = 80
export const ORGANIZATION_SLUG_MAX_LENGTH = 40

export const ORGANIZATION_TWO_FACTOR_REQUIRED
  = 'organization_two_factor_required'
export const ORGANIZATION_SOLE_OWNER = 'organization_sole_owner'

export const organizationNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(ORGANIZATION_NAME_MAX_LENGTH)

export const organizationSlugSchema = z
  .string()
  .min(2)
  .max(ORGANIZATION_SLUG_MAX_LENGTH)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    'Use lowercase letters, digits and single hyphens',
  )

export function isOrganizationManagerRole(
  role: string,
): role is typeof ORGANIZATION_MANAGER_ROLES[number] {
  return ORGANIZATION_MANAGER_ROLES.some(managerRole => managerRole === role)
}
