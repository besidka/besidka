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
export const MAX_ORGANIZATION_SEATS = 1000

export const ORGANIZATION_SUSPENDED_CODE = 'organization-suspended'

export const ORGANIZATION_INVITATION_TTL_SECONDS = 7 * 24 * 60 * 60

/** Rows of old invitations hold addresses of people who never joined. */
export const ORGANIZATION_INVITATION_RETENTION_DAYS = 30

/** Most invitation emails to one address, whoever sends them. */
export const ORGANIZATION_INVITATION_EMAILS_PER_ADDRESS_A_DAY = 5
export const ORGANIZATION_INVITATION_EMAILS_PER_SENDER_A_DAY = 50

export const ORGANIZATION_MEMBERS_PAGE_SIZE = 50

export const ORGANIZATION_LOGO_MAX_BYTES = 2 * 1024 * 1024
export const ORGANIZATION_LOGO_CHANGES_AN_HOUR = 20

/** The page sends at most 512 px. More only makes every viewer decode it. */
export const ORGANIZATION_LOGO_MAX_SIDE = 2048

export const ORGANIZATION_NAME_MAX_LENGTH = 80
export const ORGANIZATION_SLUG_MAX_LENGTH = 40

export const ORGANIZATION_TWO_FACTOR_REQUIRED
  = 'organization_two_factor_required'
export const ORGANIZATION_SOLE_OWNER = 'organization_sole_owner'

/** Page names under `/organizations/` that an organization cannot take. */
const RESERVED_ORGANIZATION_SLUGS = ['new', 'invitations', 'join']

/**
 * The slug is part of page and API paths, and the production firewall answers
 * 403 for a path that contains one of these words, see
 * `docs/agent-readiness.md`, owner runbook step 1.
 */
const FIREWALL_BLOCKED_WORDS = ['debug', 'login', 'uploads', 'php', 'aws']

export const organizationNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(ORGANIZATION_NAME_MAX_LENGTH)

export const organizationSlugSchema = z
  .string()
  .min(2, 'Use at least 2 characters')
  .max(
    ORGANIZATION_SLUG_MAX_LENGTH,
    `Use at most ${ORGANIZATION_SLUG_MAX_LENGTH} characters`,
  )
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    'Use lowercase letters, digits and single hyphens',
  )
  .refine((slug) => {
    return !RESERVED_ORGANIZATION_SLUGS.includes(slug)
  }, 'This address is reserved, choose another one')
  .refine((slug) => {
    return !FIREWALL_BLOCKED_WORDS.some(word => slug.includes(word))
  }, `The address cannot contain ${FIREWALL_BLOCKED_WORDS.join(', ')}`)

/** A slug to start from. It can be empty, for example for a Cyrillic name. */
export function suggestOrganizationSlug(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, ORGANIZATION_SLUG_MAX_LENGTH)
    .replace(/^-+|-+$/g, '')
}

export function buildOrganizationLogoPath(slug: string, name: string): string {
  return `/api/v1/organizations/${slug}/logo/${name}`
}

export function buildOrganizationInvitationPath(
  invitationId: string | number,
): string {
  return `/organizations/invitations/${invitationId}`
}

export function isOrganizationManagerRole(
  role: string,
): role is typeof ORGANIZATION_MANAGER_ROLES[number] {
  return ORGANIZATION_MANAGER_ROLES.some(managerRole => managerRole === role)
}
