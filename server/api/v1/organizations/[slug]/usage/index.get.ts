import type { OrganizationUsagePayload } from '#shared/types/organization-usage.d'
import { createError } from 'evlog'
import { defineEventHandler, getValidatedQuery } from 'nuxt/server'
import { z } from 'zod'
import {
  KEY_USAGE_MONTH_PATTERN,
  toUsageMonth,
} from '#shared/utils/key-usage'
import { openOrganizationUsage } from '~~/server/utils/organizations/usage-request'
import { loadOrganizationUsage } from '~~/server/utils/organizations/usage-store'

const querySchema = z.object({
  month: z.string().regex(KEY_USAGE_MONTH_PATTERN).optional(),
  member: z.coerce.number().int().min(0).optional(),
})

/**
 * What the keys of the organization cost in a month: per member, feature and
 * model. Counts for owners and admins, never a title or text of a chat.
 */
export default defineEventHandler(
  async (event): Promise<OrganizationUsagePayload> => {
    const { organization, userId } = await openOrganizationUsage(event)
    const query = await getValidatedQuery(event, querySchema.safeParse)

    if (query.error) {
      throw createError({
        message: 'Invalid query',
        status: 400,
        why: query.error.message,
      })
    }

    return await loadOrganizationUsage(useDb(), {
      organizationId: organization.id,
      userId,
      month: query.data.month ?? toUsageMonth(new Date()),
      memberUserId: query.data.member,
    })
  },
)
