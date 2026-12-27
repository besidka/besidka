import type { RequestEvent } from 'nuxt/server'
import type { OrganizationRequestContext } from '~~/server/utils/organizations/request'
import { z } from 'zod'
import {
  ORGANIZATION_LIMIT_MAX,
  ORGANIZATION_LIMIT_MIN,
} from '#shared/utils/organization-usage'
import { enforceKeysRateLimit } from '~~/server/utils/keys-rate-limit'
import {
  requireOrganizationManager,
  requireOrganizationMember,
} from '~~/server/utils/organizations/request'

const READ_RATE_LIMIT = { window: 60, max: 120 }

/** In USD, without parts of a cent. */
export const monthlyLimitSchema = z
  .number()
  .min(ORGANIZATION_LIMIT_MIN)
  .max(ORGANIZATION_LIMIT_MAX)
  .multipleOf(0.01)

async function limitReads(
  event: RequestEvent,
  context: OrganizationRequestContext,
): Promise<OrganizationRequestContext> {
  await enforceKeysRateLimit(
    event,
    String(context.userId),
    'organization-usage-rate-limit:get',
    READ_RATE_LIMIT,
  )

  return context
}

/** The numbers of everybody are for owners and admins. */
export async function openOrganizationUsage(
  event: RequestEvent,
): Promise<OrganizationRequestContext> {
  return await limitReads(event, await requireOrganizationManager(event))
}

/** Every member sees their own numbers. */
export async function openOwnOrganizationUsage(
  event: RequestEvent,
): Promise<OrganizationRequestContext> {
  return await limitReads(event, await requireOrganizationMember(event))
}
