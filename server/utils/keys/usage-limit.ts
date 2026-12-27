import type { SQL } from 'drizzle-orm'
import { sql } from 'drizzle-orm'
import { createError } from 'evlog'
import {
  formatUsageResetDay,
  getUsageMonthRange,
  toUsageMonth,
} from '#shared/utils/key-usage'
import {
  ORGANIZATION_LIMIT_REACHED_CODE,
  formatLimitAmount,
} from '#shared/utils/organization-usage'
import * as schema from '~~/server/db/schema'

/**
 * The monthly limit of a member (BES-765). The resolver asks it for every key
 * of an organization, so no feature can forget it. It has no reservation: a
 * request that is already running may go over the limit by its own price.
 */

const { keyUsageDaily, organizationMembers, organizations } = schema

/** The member's own limit or the one of the organization. Null: no limit. */
export const memberMonthlyLimit = sql<number | null>`
  case when ${organizationMembers.hasOwnMonthlyLimit} = 1
    then ${organizationMembers.monthlyLimit}
    else ${organizations.memberMonthlyLimit}
  end
`

/** What a member has cost an organization since the first of the month. */
export function selectMemberSpend(
  organizationId: number | SQL,
  userId: number | SQL,
  now: Date = new Date(),
): SQL<number> {
  const { before, from } = getUsageMonthRange(toUsageMonth(now))

  return sql<number>`(
    select coalesce(sum(${keyUsageDaily.cost}), 0)
    from ${keyUsageDaily}
    where ${keyUsageDaily.payerType} = 'organization'
      and ${keyUsageDaily.payerId} = ${organizationId}
      and ${keyUsageDaily.userId} = ${userId}
      and ${keyUsageDaily.day} >= ${from}
      and ${keyUsageDaily.day} < ${before}
  )`
}

/**
 * The limit that the member has reached, or null. The sum is read only for
 * a member who has a limit.
 */
export function selectReachedLimit(
  organizationId: number,
  userId: number,
): SQL<number | null> {
  return sql<number | null>`
    case when ${memberMonthlyLimit} is not null
      and ${selectMemberSpend(organizationId, userId)}
        >= ${memberMonthlyLimit}
    then ${memberMonthlyLimit} end
  `
}

/** A toast shows only `why`, so it says all that a person has to know. */
export function createLimitReachedError(limit: number) {
  return createError({
    message: 'You reached your monthly limit in this organization',
    status: 429,
    code: ORGANIZATION_LIMIT_REACHED_CODE,
    why: `The organization pays up to ${formatLimitAmount(limit)} a month for `
      + `your requests. It starts again on ${formatUsageResetDay(new Date())} `
      + '(UTC), and an owner or admin can raise it.',
    fix: 'Ask an owner or admin for a higher limit, or switch to your personal '
      + 'space.',
  })
}

/** Such an error never came from a provider, so its words must stay. */
export function isLimitReachedError(
  error: unknown,
): error is Error & { status: number, why?: string, fix?: string } {
  return error instanceof Error
    && 'code' in error
    && error.code === ORGANIZATION_LIMIT_REACHED_CODE
}
