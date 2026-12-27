import { APIError } from 'better-auth/api'
import { z } from 'zod'
import { ADMIN_STEP_UP_REQUIRED } from '#shared/utils/admin-step-up'
import {
  ORGANIZATION_ROLES,
  ORGANIZATION_SUSPENDED_CODE,
  ORGANIZATION_TWO_FACTOR_REQUIRED,
  organizationNameSchema,
  organizationSlugSchema,
} from '#shared/utils/organizations'
import { hasRecentStepUp } from '~~/server/utils/admin/step-up'
import {
  isAnyOrganizationMember,
  isMemberOfSuspendedOrganization,
  isOrganizationManager,
  loadOrganizationAccess,
} from '~~/server/utils/organizations/access'

const ORGANIZATION_PATH_PREFIX = '/organization/'

/**
 * - `use`: anyone who has the feature. The endpoint checks the membership or
 *   the address of the invitation.
 * - `read`: an owner or admin with two-factor authentication. The guard
 *   checks the role, because the endpoint would answer every member.
 * - `change`: also needs an authenticator code typed in the last minutes. The
 *   endpoint checks the role.
 */
type OrganizationRequestAccess = 'use' | 'read' | 'change'

interface OrganizationRequestRule {
  access: OrganizationRequestAccess
  /**
   * Answers a member who lost the feature too. An only owner has to hand the
   * organization over or delete it before the account can go, so these stay
   * open when the site admin takes the feature away or suspends the
   * organization.
   */
  isWayOut?: true
  input: z.ZodType
}

// Better Auth turns an id into a number with `Number()`, so "05" or " 5"
// would name the same row while its own string comparisons fail.
const idSchema = z.string().regex(/^[1-9]\d{0,14}$/)
const organizationIdSchema = z.strictObject({ organizationId: idSchema })
const invitationIdSchema = z.strictObject({ invitationId: idSchema })
const roleSchema = z.enum(ORGANIZATION_ROLES)
const emptySchema = z.strictObject({})
const pageNumberSchema = z.coerce.number().int().min(0).max(1000)

/**
 * Every organization endpoint that answers, and the exact input it takes. An
 * endpoint that is not here, such as one that a Better Auth update adds, is a
 * 404. An owner may be in several organizations and several tabs, so every
 * change names its organization and never falls back to the active one.
 */
export const ORGANIZATION_REQUEST_RULES: Record<
  string,
  OrganizationRequestRule
> = {
  '/organization/create': {
    access: 'change',
    input: z.strictObject({
      name: organizationNameSchema,
      slug: organizationSlugSchema,
      keepCurrentActiveOrganization: z.boolean().optional(),
    }),
  },
  '/organization/update': {
    access: 'change',
    input: z.strictObject({
      organizationId: idSchema,
      data: z.strictObject({
        name: organizationNameSchema.optional(),
        slug: organizationSlugSchema.optional(),
      }).refine((data) => {
        return data.name !== undefined || data.slug !== undefined
      }, 'Nothing to change'),
    }),
  },
  '/organization/delete': {
    access: 'change',
    isWayOut: true,
    input: organizationIdSchema,
  },
  '/organization/invite-member': {
    access: 'change',
    input: z.strictObject({
      organizationId: idSchema,
      email: z.email().max(254),
      role: roleSchema,
      resend: z.boolean().optional(),
    }),
  },
  '/organization/cancel-invitation': {
    access: 'change',
    input: invitationIdSchema,
  },
  '/organization/remove-member': {
    access: 'change',
    input: z.strictObject({
      organizationId: idSchema,
      memberIdOrEmail: idSchema,
    }),
  },
  '/organization/update-member-role': {
    access: 'change',
    isWayOut: true,
    input: z.strictObject({
      organizationId: idSchema,
      memberId: idSchema,
      role: roleSchema,
    }),
  },
  '/organization/list-members': {
    access: 'read',
    isWayOut: true,
    input: z.strictObject({
      organizationId: idSchema,
      limit: pageNumberSchema.optional(),
      offset: pageNumberSchema.optional(),
    }),
  },
  '/organization/list-invitations': {
    access: 'read',
    input: organizationIdSchema,
  },
  '/organization/list': { access: 'use', isWayOut: true, input: emptySchema },
  '/organization/get-organization': {
    access: 'use',
    input: organizationIdSchema.partial(),
  },
  '/organization/get-active-member-role': {
    access: 'use',
    input: organizationIdSchema.partial(),
  },
  '/organization/set-active': {
    access: 'use',
    input: z.strictObject({ organizationId: idSchema.nullable() }),
  },
  '/organization/leave': {
    access: 'use',
    isWayOut: true,
    input: organizationIdSchema,
  },
  '/organization/list-user-invitations': { access: 'use', input: emptySchema },
  '/organization/get-invitation': {
    access: 'use',
    input: z.strictObject({ id: idSchema }),
  },
  '/organization/accept-invitation': {
    access: 'use',
    input: invitationIdSchema,
  },
  '/organization/reject-invitation': {
    access: 'use',
    input: invitationIdSchema,
  },
}

export interface OrganizationRequest {
  path: string
  body: unknown
  query: unknown
  session: { userId: number, token: string } | null
}

export function isOrganizationPath(path: string): boolean {
  return path.startsWith(ORGANIZATION_PATH_PREFIX)
}

function throwNotFound(): never {
  throw new APIError('NOT_FOUND', { message: 'Not found' })
}

function isEmptyInput(value: unknown): boolean {
  return !value || Object.keys(value).length === 0
}

/**
 * An endpoint reads either the body or the query. A request with both could
 * show one organization to this check and another one to the endpoint.
 */
function readInput(
  rule: OrganizationRequestRule,
  request: OrganizationRequest,
): Record<string, unknown> {
  const hasBothSources = !isEmptyInput(request.body)
    && !isEmptyInput(request.query)
  const input = rule.input.safeParse(
    isEmptyInput(request.body) ? request.query ?? {} : request.body,
  )

  if (hasBothSources || !input.success) {
    throw new APIError('BAD_REQUEST', {
      message: input.success
        ? 'Send the input once'
        : z.prettifyError(input.error),
      code: 'INVALID_ORGANIZATION_REQUEST',
    })
  }

  return input.data as Record<string, unknown>
}

/**
 * Runs before every endpoint of the organization plugin. It hides the feature
 * from everyone who does not have it, except the ways out for members, takes
 * only the input that Besidka uses, and holds owners and admins to two-factor
 * authentication. The plugin then checks the role of the person in that
 * organization. Returns the checked input.
 */
export async function guardOrganizationRequest(
  db: ReturnType<typeof useDb>,
  request: OrganizationRequest,
): Promise<Record<string, unknown>> {
  const rule = Object.hasOwn(ORGANIZATION_REQUEST_RULES, request.path)
    ? ORGANIZATION_REQUEST_RULES[request.path]
    : undefined

  if (!rule) {
    throwNotFound()
  }

  if (!request.session) {
    throw new APIError('UNAUTHORIZED', { message: 'Not authenticated' })
  }

  const { userId, token } = request.session
  const access = await loadOrganizationAccess(db, userId)

  if (
    !access.canUse
    && !(rule.isWayOut && await isAnyOrganizationMember(db, userId))
  ) {
    throwNotFound()
  }

  const input = readInput(rule, request)

  if (
    !rule.isWayOut
    && input.organizationId
    && await isMemberOfSuspendedOrganization(
      db,
      userId,
      Number(input.organizationId),
    )
  ) {
    throw new APIError('FORBIDDEN', {
      message: 'The site admin suspended this organization',
      code: ORGANIZATION_SUSPENDED_CODE,
    })
  }

  if (rule.access === 'use') {
    return input
  }

  if (access.isTwoFactorMissing) {
    throw new APIError('FORBIDDEN', {
      message: 'Turn on two-factor authentication to manage an organization',
      code: ORGANIZATION_TWO_FACTOR_REQUIRED,
    })
  }

  if (rule.access === 'read') {
    const organizationId = Number(input.organizationId)

    if (!await isOrganizationManager(db, userId, organizationId)) {
      throw new APIError('FORBIDDEN', {
        message: 'Only owners and admins of the organization can see this',
        code: 'NOT_AN_ORGANIZATION_MANAGER',
      })
    }

    return input
  }

  if (access.isStepUpRequired && !await hasRecentStepUp(db, token)) {
    throw new APIError('FORBIDDEN', {
      message: 'Confirm it\'s you with a code from your authenticator app',
      code: ADMIN_STEP_UP_REQUIRED,
    })
  }

  return input
}
