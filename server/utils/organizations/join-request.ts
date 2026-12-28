import type { RequestEvent } from 'nuxt/server'
import type { JoinableOrganization } from '#shared/types/organization-domains.d'
import type { TelemetryAdminAction } from '#shared/utils/organization-telemetry'
import type { OrganizationDomainRow } from '~~/server/utils/organizations/domains'
import type { Joiner } from '~~/server/utils/organizations/join'
import type {
  OrganizationRequestContext,
} from '~~/server/utils/organizations/request'
import { createError } from 'evlog'
import { createFeatureUnavailableError } from '~~/server/utils/features/guards'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { enforceKeysRateLimit } from '~~/server/utils/keys-rate-limit'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { findOrganizationDomain } from '~~/server/utils/organizations/domains'
import { findJoinableOrganization } from '~~/server/utils/organizations/join'
import {
  requireOrganizationChange,
  requireOrganizationOwnerChange,
  requireOrganizationRequester,
} from '~~/server/utils/organizations/request'
import { reportAdminChange } from '~~/server/utils/organizations/telemetry/record'

const RATE_LIMIT_PREFIX = 'organization-join-rate-limit'
const DOMAIN_RATE_LIMIT = { window: 60, max: 20 }
const ANSWER_RATE_LIMIT = { window: 60, max: 60 }
const JOIN_RATE_LIMIT = { window: 60, max: 10 }
const ID_PATTERN = /^[1-9]\d{0,14}$/

export type OrganizationJoinAction
  = | 'domain-add'
    | 'domain-check'
    | 'domain-join-mode'
    | 'domain-delete'
    | 'join-request'
    | 'join-request-cancel'
    | 'join-request-approve'
    | 'join-request-decline'
    | 'join-by-domain'
    | 'company-sign-in-save'
    | 'company-sign-in-delete'

export function logOrganizationJoin(
  event: RequestEvent,
  input: {
    action: OrganizationJoinAction
    userId: number
    organizationId: number
  },
  details: Record<string, string | number> = {},
): void {
  const { userId, ...organization } = input

  useRequestLogger(event).set({
    userId,
    attributes: { organization: { ...organization, ...details } },
  })
}

/** The same after a change of an owner or admin, which their service gets. */
export function logOrganizationJoinChange(
  event: RequestEvent,
  input: {
    action: Extract<OrganizationJoinAction, TelemetryAdminAction>
    userId: number
    organizationId: number
  },
  details: Record<string, string | number> = {},
): void {
  logOrganizationJoin(event, input, details)
  reportAdminChange(event, {
    organizationId: input.organizationId,
    actorUserId: input.userId,
  }, input.action, details)
}

/** The number in the path, or null for anything but its one spelling. */
export function readIdParam(
  event: RequestEvent,
  name: string = 'id',
): number | null {
  const id = getDecodedRouterParams(event)[name] ?? ''

  return ID_PATTERN.test(id) ? Number(id) : null
}

/** An owner with a fresh code, before a change of the domains. */
export async function openDomainChange(
  event: RequestEvent,
): Promise<OrganizationRequestContext> {
  const context = await requireOrganizationOwnerChange(event)

  await requireLegalConsent(context.userId)
  await enforceKeysRateLimit(
    event,
    String(context.userId),
    `${RATE_LIMIT_PREFIX}:domain`,
    DOMAIN_RATE_LIMIT,
  )

  return context
}

export interface DomainChange extends OrganizationRequestContext {
  domain: OrganizationDomainRow
}

/** The same for a domain that this organization has on its list. */
export async function openSavedDomainChange(
  event: RequestEvent,
): Promise<DomainChange> {
  const context = await openDomainChange(event)
  const domainId = readIdParam(event)
  const domain = domainId === null
    ? null
    : await findOrganizationDomain(
      useDb(),
      context.organization.id,
      domainId,
    )

  if (!domain) {
    throw createError({ message: 'Domain not found', status: 404 })
  }

  return { ...context, domain }
}

/** An owner or admin with a fresh code, before they answer a request. */
export async function openJoinRequestAnswer(
  event: RequestEvent,
): Promise<OrganizationRequestContext> {
  const context = await requireOrganizationChange(event)

  await enforceKeysRateLimit(
    event,
    String(context.userId),
    `${RATE_LIMIT_PREFIX}:answer`,
    ANSWER_RATE_LIMIT,
  )

  return context
}

export function createJoinRequestGoneError() {
  return createError({
    message: 'This request is not open any more',
    status: 404,
    why: 'The person canceled it, joined in another way, cannot use '
      + 'organizations, or no longer has a confirmed address on your domain.',
  })
}

export function createNoSeatsError(fix: string) {
  return createError({
    message: 'No seats are left in this organization',
    status: 409,
    code: 'ORGANIZATION_HAS_NO_SEATS',
    fix,
  })
}

/**
 * The signed-in person, if they have the feature and a verified address.
 * Everybody else gets the 404 of a page that does not exist.
 */
export async function requireJoiner(event: RequestEvent): Promise<Joiner> {
  const { access, userId } = await requireOrganizationRequester(event)

  if (!access.canUse || !access.verifiedEmail) {
    throw createFeatureUnavailableError()
  }

  return { userId, email: access.verifiedEmail }
}

export async function requireJoinableOrganization(
  joiner: Joiner,
): Promise<JoinableOrganization> {
  const organization = await findJoinableOrganization(useDb(), joiner)

  if (!organization) {
    throw createError({
      message: 'No organization to join',
      status: 404,
      why: 'No organization is open to people with your email address.',
    })
  }

  return organization
}

export async function limitJoinChanges(
  event: RequestEvent,
  userId: number,
): Promise<void> {
  await enforceKeysRateLimit(
    event,
    String(userId),
    `${RATE_LIMIT_PREFIX}:join`,
    JOIN_RATE_LIMIT,
  )
}
