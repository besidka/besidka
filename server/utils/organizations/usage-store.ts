import type {
  KeyUsageTotals,
  OrganizationLimitEventItem,
  OrganizationOwnUsagePayload,
  OrganizationUsageMember,
  OrganizationUsagePayload,
} from '#shared/types/organization-usage.d'
import type { OrganizationLimitAction } from '#shared/utils/organization-features'
import type { OrganizationPolicyChange } from '~~/server/utils/organizations/policy-store'
import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import {
  getUsageMonthRange,
  toUsageMonth,
} from '#shared/utils/key-usage'
import {
  ORGANIZATION_LIMIT_ACTIONS,
  ORGANIZATION_POLICY_EVENTS_LIMIT,
} from '#shared/utils/organization-features'
import * as schema from '~~/server/db/schema'
import { memberMonthlyLimit } from '~~/server/utils/keys/usage-limit'
import { recordOrganizationEvent } from '~~/server/utils/organizations/policy-store'

/**
 * What the keys of an organization cost, and the monthly limits of its
 * members (BES-765). It adds up `key_usage_daily` and never reads a chat. See
 * "Usage and limits" in `docs/organizations.md`.
 */

type DbClient = ReturnType<typeof useDb>

const {
  keyUsageDaily,
  organizationMembers,
  organizationPolicyEvents,
  organizations,
  users,
} = schema

function sumOf(
  column: typeof keyUsageDaily.cost | typeof keyUsageDaily.requests,
) {
  return sql<number>`coalesce(sum(${column}), 0)`.mapWith(Number)
}

const TOTALS = {
  cost: sumOf(keyUsageDaily.cost),
  requests: sumOf(keyUsageDaily.requests),
  inputTokens: sumOf(keyUsageDaily.inputTokens),
  outputTokens: sumOf(keyUsageDaily.outputTokens),
  estimatedRequests: sumOf(keyUsageDaily.estimatedRequests),
  unpricedRequests: sumOf(keyUsageDaily.unpricedRequests),
}

const NO_USAGE: KeyUsageTotals = {
  cost: 0,
  requests: 0,
  inputTokens: 0,
  outputTokens: 0,
  estimatedRequests: 0,
  unpricedRequests: 0,
}

function ofOrganization(organizationId: number) {
  return and(
    eq(keyUsageDaily.payerType, 'organization'),
    eq(keyUsageDaily.payerId, organizationId),
  )
}

function ofMonth(organizationId: number, month: string, userId?: number) {
  const { before, from } = getUsageMonthRange(month)

  return and(
    ofOrganization(organizationId),
    gte(keyUsageDaily.day, from),
    lt(keyUsageDaily.day, before),
    userId === undefined ? undefined : eq(keyUsageDaily.userId, userId),
  )
}

function listMonths(rows: { month: string }[], now: Date): string[] {
  return [...new Set([toUsageMonth(now), ...rows.map(row => row.month)])]
    .toSorted()
    .toReversed()
}

export async function loadOrganizationUsage(
  db: DbClient,
  input: {
    organizationId: number
    /** Who asks. */
    userId: number
    month: string
    memberUserId?: number
  },
): Promise<OrganizationUsagePayload> {
  const { memberUserId, month, organizationId } = input
  const filter = ofMonth(organizationId, month, memberUserId)
  const byCost = [desc(TOTALS.cost), desc(TOTALS.requests)]
  const usageMonth = sql<string>`substr(${keyUsageDaily.day}, 1, 7)`
  const [months, [totals], features, models, spenders, members, [saved]]
    = await db.batch([
      db
        .selectDistinct({ month: usageMonth.as('month') })
        .from(keyUsageDaily)
        .where(ofOrganization(organizationId)),
      db.select(TOTALS).from(keyUsageDaily).where(filter),
      db
        .select({ feature: keyUsageDaily.feature, ...TOTALS })
        .from(keyUsageDaily)
        .where(filter)
        .groupBy(keyUsageDaily.feature)
        .orderBy(...byCost),
      db
        .select({
          provider: keyUsageDaily.provider,
          model: keyUsageDaily.model,
          ...TOTALS,
        })
        .from(keyUsageDaily)
        .where(filter)
        .groupBy(keyUsageDaily.provider, keyUsageDaily.model)
        .orderBy(...byCost),
      db
        .select({
          userId: keyUsageDaily.userId,
          name: users.name,
          email: users.email,
          ...TOTALS,
        })
        .from(keyUsageDaily)
        .leftJoin(users, eq(users.id, keyUsageDaily.userId))
        .where(ofMonth(organizationId, month))
        .groupBy(keyUsageDaily.userId),
      db
        .select({
          userId: organizationMembers.userId,
          name: users.name,
          email: users.email,
          role: organizationMembers.role,
          hasOwnMonthlyLimit: organizationMembers.hasOwnMonthlyLimit,
          monthlyLimit: memberMonthlyLimit,
        })
        .from(organizationMembers)
        .innerJoin(
          organizations,
          eq(organizations.id, organizationMembers.organizationId),
        )
        .innerJoin(users, eq(users.id, organizationMembers.userId))
        .where(eq(organizationMembers.organizationId, organizationId)),
      db
        .select({ memberMonthlyLimit: organizations.memberMonthlyLimit })
        .from(organizations)
        .where(eq(organizations.id, organizationId)),
    ])

  return {
    month,
    months: listMonths(months, new Date()),
    member: memberUserId === undefined ? null : String(memberUserId),
    totals: totals ?? NO_USAGE,
    features,
    models,
    members: mergeMembers(spenders, members, input.userId),
    memberMonthlyLimit: saved?.memberMonthlyLimit ?? null,
  }
}

type Spender = KeyUsageTotals & {
  userId: number
  name: string | null
  email: string | null
}

type LimitedMember = Pick<
  OrganizationUsageMember,
  'name' | 'email' | 'role' | 'monthlyLimit'
> & { userId: number, hasOwnMonthlyLimit: boolean | null }

/** Everybody who is a member now, and everybody who spent something. */
function mergeMembers(
  spenders: Spender[],
  members: LimitedMember[],
  viewerId: number,
): OrganizationUsageMember[] {
  const usageByUserId = new Map(spenders.map(({ userId, ...spender }) => {
    return [userId, spender]
  }))
  const memberIds = new Set(members.map(member => member.userId))
  const former = spenders
    .filter(spender => !memberIds.has(spender.userId))
    .map((spender) => {
      return {
        ...spender,
        role: null,
        hasOwnLimit: false,
        monthlyLimit: null,
      }
    })

  return [
    ...members.map(({ hasOwnMonthlyLimit, ...member }) => {
      return {
        ...NO_USAGE,
        ...usageByUserId.get(member.userId),
        ...member,
        hasOwnLimit: hasOwnMonthlyLimit === true,
      }
    }),
    ...former,
  ]
    .toSorted((first, second) => {
      return second.cost - first.cost
        || second.requests - first.requests
        || (first.name ?? '').localeCompare(second.name ?? '')
    })
    .map(({ userId, ...member }) => {
      return {
        ...member,
        userId: String(userId),
        isYou: userId === viewerId,
      }
    })
}

/** The numbers of one member in the current month, for this member. */
export async function loadOwnOrganizationUsage(
  db: DbClient,
  organizationId: number,
  userId: number,
): Promise<OrganizationOwnUsagePayload> {
  const month = toUsageMonth(new Date())
  const [[totals], [member]] = await db.batch([
    db
      .select(TOTALS)
      .from(keyUsageDaily)
      .where(ofMonth(organizationId, month, userId)),
    db
      .select({ monthlyLimit: memberMonthlyLimit })
      .from(organizationMembers)
      .innerJoin(
        organizations,
        eq(organizations.id, organizationMembers.organizationId),
      )
      .where(and(
        eq(organizationMembers.organizationId, organizationId),
        eq(organizationMembers.userId, userId),
      )),
  ])

  return {
    month,
    cost: totals?.cost ?? 0,
    requests: totals?.requests ?? 0,
    unpricedRequests: totals?.unpricedRequests ?? 0,
    monthlyLimit: member?.monthlyLimit ?? null,
  }
}

/** Null takes the limit away. */
export async function setMemberMonthlyLimit(
  db: DbClient,
  change: OrganizationPolicyChange,
  limit: number | null,
): Promise<void> {
  await db.batch([
    recordOrganizationEvent(
      db,
      change,
      {
        action: limit === null ? 'limit-removed' : 'limit-set',
        amount: limit,
      },
      sql`${organizations.memberMonthlyLimit} is not ${limit}`,
    ),
    db
      .update(organizations)
      .set({ memberMonthlyLimit: limit })
      .where(eq(organizations.id, change.organizationId)),
  ])
}

/** `default` follows the organization, null is no limit at all. */
export type OwnMonthlyLimit = 'default' | number | null

const ACTION_BY_LIMIT_KIND = {
  default: 'member-limit-default',
  none: 'member-limit-none',
  amount: 'member-limit-set',
} as const satisfies Record<string, OrganizationLimitAction>

/** False when this person is not a member any more. */
export async function setOwnMonthlyLimit(
  db: DbClient,
  change: OrganizationPolicyChange,
  memberUserId: number,
  limit: OwnMonthlyLimit,
): Promise<boolean> {
  const hasOwnMonthlyLimit = limit !== 'default'
  const monthlyLimit = limit === 'default' ? null : limit
  const kind = limit === 'default'
    ? 'default'
    : limit === null ? 'none' : 'amount'
  const [, updated] = await db.batch([
    recordOrganizationEvent(
      db,
      change,
      {
        action: ACTION_BY_LIMIT_KIND[kind],
        amount: monthlyLimit,
        memberUserId,
      },
      sql`exists (
        select 1 from ${organizationMembers}
        where ${organizationMembers.organizationId} = ${change.organizationId}
          and ${organizationMembers.userId} = ${memberUserId}
          and (
            coalesce(${organizationMembers.hasOwnMonthlyLimit}, 0)
              <> ${hasOwnMonthlyLimit ? 1 : 0}
            or ${organizationMembers.monthlyLimit} is not ${monthlyLimit}
          )
      )`,
    ),
    db
      .update(organizationMembers)
      .set({ hasOwnMonthlyLimit, monthlyLimit })
      .where(and(
        eq(organizationMembers.organizationId, change.organizationId),
        eq(organizationMembers.userId, memberUserId),
      ))
      .returning({ id: organizationMembers.id }),
  ])

  return updated.length > 0
}

export async function listOrganizationLimitEvents(
  db: DbClient,
  organizationId: number,
): Promise<OrganizationLimitEventItem[]> {
  const members = alias(users, 'limited_members')
  const rows = await db
    .select({
      id: organizationPolicyEvents.id,
      action: organizationPolicyEvents.action,
      amount: organizationPolicyEvents.amount,
      createdAt: organizationPolicyEvents.createdAt,
      memberName: members.name,
      actorName: users.name,
    })
    .from(organizationPolicyEvents)
    .leftJoin(users, eq(users.id, organizationPolicyEvents.actorUserId))
    .leftJoin(members, eq(members.id, organizationPolicyEvents.memberUserId))
    .where(and(
      eq(organizationPolicyEvents.organizationId, organizationId),
      inArray(organizationPolicyEvents.action, [
        ...ORGANIZATION_LIMIT_ACTIONS,
      ]),
    ))
    .orderBy(desc(organizationPolicyEvents.id))
    .limit(ORGANIZATION_POLICY_EVENTS_LIMIT)

  return rows.map((row) => {
    return {
      ...row,
      id: String(row.id),
      action: row.action as OrganizationLimitAction,
      createdAt: row.createdAt.toISOString(),
    }
  })
}
