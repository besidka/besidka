import type { RequestEvent } from 'nuxt/server'
import type { OrganizationAccess } from '~~/server/utils/organizations/access'
import type {
  OrganizationMembership,
} from '~~/server/utils/organizations/queries'
import { createError } from 'evlog'
import { ADMIN_STEP_UP_REQUIRED } from '#shared/utils/admin-step-up'
import {
  ORGANIZATION_TWO_FACTOR_REQUIRED,
  isOrganizationManagerRole,
} from '#shared/utils/organizations'
import { hasRecentStepUp } from '~~/server/utils/admin/step-up'
import { createFeatureUnavailableError } from '~~/server/utils/features/guards'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { loadOrganizationAccess } from '~~/server/utils/organizations/access'
import {
  createOrganizationSuspendedError,
} from '~~/server/utils/organizations/policy'
import {
  findOrganizationMembership,
} from '~~/server/utils/organizations/queries'

export interface OrganizationRequester {
  userId: number
  sessionToken: string
  access: OrganizationAccess
}

/**
 * Besidka's own organization routes follow the rules that
 * `guardOrganizationRequest` sets for the endpoints of the plugin.
 */
export async function requireOrganizationRequester(
  event: RequestEvent,
): Promise<OrganizationRequester> {
  event.res.headers.set('Cache-Control', 'private, no-store')

  const session = await useUserSession()

  if (!session) {
    throw useUnauthorizedError()
  }

  const userId = Number(session.user.id)

  return {
    userId,
    sessionToken: session.session.token,
    access: await loadOrganizationAccess(useDb(), userId),
  }
}

export interface OrganizationRequestContext extends OrganizationRequester {
  organization: OrganizationMembership
}

/**
 * The organization of the `slug` parameter, for a member of it. Everybody
 * else gets the same 404 as for a slug that does not exist. A member who lost
 * the feature, or whose organization is suspended, passes only where
 * `isWayOut` is set.
 */
export async function requireOrganizationMember(
  event: RequestEvent,
  options: { isWayOut?: boolean } = {},
): Promise<OrganizationRequestContext> {
  const requester = await requireOrganizationRequester(event)
  const { slug } = getDecodedRouterParams(event)
  const organization = requester.access.canUse || options.isWayOut
    ? await findOrganizationMembership(useDb(), requester.userId, slug ?? '')
    : null

  if (!organization) {
    throw createFeatureUnavailableError()
  }

  if (organization.suspendedAt && !options.isWayOut) {
    throw createOrganizationSuspendedError(organization.name)
  }

  return { ...requester, organization }
}

export async function requireOrganizationManager(
  event: RequestEvent,
  options: { isWayOut?: boolean } = {},
): Promise<OrganizationRequestContext> {
  const context = await requireOrganizationMember(event, options)

  if (!isOrganizationManagerRole(context.organization.role)) {
    throw createError({
      message: 'Only owners and admins of the organization can do this',
      status: 403,
      code: 'NOT_AN_ORGANIZATION_MANAGER',
    })
  }

  if (context.access.isTwoFactorMissing) {
    throw createError({
      message: 'Turn on two-factor authentication to manage an organization',
      status: 403,
      code: ORGANIZATION_TWO_FACTOR_REQUIRED,
    })
  }

  return context
}

/** A change also needs an authenticator code from the last few minutes. */
export async function requireOrganizationChange(
  event: RequestEvent,
): Promise<OrganizationRequestContext> {
  const context = await requireOrganizationManager(event)

  if (
    context.access.isStepUpRequired
    && !await hasRecentStepUp(useDb(), context.sessionToken)
  ) {
    throw createError({
      message: 'Confirm it\'s you with a code from your authenticator app',
      status: 403,
      code: ADMIN_STEP_UP_REQUIRED,
    })
  }

  return context
}

/** Who gets in by their address is for owners to decide, not for admins. */
export async function requireOrganizationOwnerChange(
  event: RequestEvent,
): Promise<OrganizationRequestContext> {
  const context = await requireOrganizationChange(event)

  if (context.organization.role !== 'owner') {
    throw createError({
      message: 'Only an owner of the organization can do this',
      status: 403,
      code: 'NOT_AN_ORGANIZATION_OWNER',
    })
  }

  return context
}
