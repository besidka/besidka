import type { RequestEvent } from 'nuxt/server'
import type {
  OrganizationAppearanceAction,
  OrganizationLimitAction,
  OrganizationPolicyAction,
} from '#shared/utils/organization-features'
import type { OrganizationPolicyChange } from '~~/server/utils/organizations/policy-store'
import type { OrganizationRequestContext } from '~~/server/utils/organizations/request'
import { enforceKeysRateLimit } from '~~/server/utils/keys-rate-limit'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  requireOrganizationChange,
  requireOrganizationManager,
} from '~~/server/utils/organizations/request'

const READ_RATE_LIMIT = { window: 60, max: 120 }
const CHANGE_RATE_LIMIT = { window: 60, max: 60 }
const RATE_LIMIT_PREFIX = 'organization-policy-rate-limit'

export async function openOrganizationPolicy(
  event: RequestEvent,
): Promise<OrganizationRequestContext> {
  const context = await requireOrganizationManager(event)

  await enforceKeysRateLimit(
    event,
    String(context.userId),
    `${RATE_LIMIT_PREFIX}:get`,
    READ_RATE_LIMIT,
  )

  return context
}

/** Like the keys, every change asks for a fresh authenticator code. */
export async function openOrganizationPolicyChange(
  event: RequestEvent,
): Promise<OrganizationPolicyChange> {
  const { organization, userId } = await requireOrganizationChange(event)

  await requireLegalConsent(userId)
  await enforceKeysRateLimit(
    event,
    String(userId),
    `${RATE_LIMIT_PREFIX}:change`,
    CHANGE_RATE_LIMIT,
  )

  return { organizationId: organization.id, actorUserId: userId }
}

export function logOrganizationPolicyChange(
  event: RequestEvent,
  change: OrganizationPolicyChange,
  action: OrganizationPolicyAction
    | OrganizationLimitAction
    | OrganizationAppearanceAction,
  details: Record<string, string | number> = {},
): void {
  useRequestLogger(event).set({
    userId: change.actorUserId,
    attributes: {
      organization: {
        action,
        organizationId: change.organizationId,
        ...details,
      },
    },
  })
}
