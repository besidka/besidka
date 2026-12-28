import type { RequestEvent } from 'nuxt/server'
import type { OrganizationPolicyChange } from '~~/server/utils/organizations/policy-store'
import type { OrganizationMembership } from '~~/server/utils/organizations/queries'
import type { OrganizationRequestContext } from '~~/server/utils/organizations/request'
import { enforceKeysRateLimit } from '~~/server/utils/keys-rate-limit'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import {
  requireOrganizationChange,
  requireOrganizationManager,
} from '~~/server/utils/organizations/request'

/** Both send a request to an address that a person chose. */
const SEND_RATE_LIMIT = { window: 60, max: 10 }
const SEND_RATE_LIMIT_PREFIX = 'organization-telemetry-rate-limit:send'

export async function openTelemetryCheck(
  event: RequestEvent,
): Promise<OrganizationRequestContext> {
  const context = await requireOrganizationManager(event)

  await enforceKeysRateLimit(
    event,
    String(context.userId),
    SEND_RATE_LIMIT_PREFIX,
    SEND_RATE_LIMIT,
  )

  return context
}

export interface TelemetrySaveContext {
  change: OrganizationPolicyChange
  organization: OrganizationMembership
}

/** An owner or admin with a fresh authenticator code. */
export async function openTelemetrySave(
  event: RequestEvent,
): Promise<TelemetrySaveContext> {
  const { organization, userId } = await requireOrganizationChange(event)

  await requireLegalConsent(userId)
  await enforceKeysRateLimit(
    event,
    String(userId),
    SEND_RATE_LIMIT_PREFIX,
    SEND_RATE_LIMIT,
  )

  return {
    change: { organizationId: organization.id, actorUserId: userId },
    organization,
  }
}
