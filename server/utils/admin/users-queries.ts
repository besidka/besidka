import type {
  AdminUserCounts,
  AdminUserDetail,
  AdminUserList,
  AdminUserSignInMethod,
} from '#shared/types/admin-users.d'
import type { StoragePlan } from '#shared/utils/storage-plan'
import type { FeatureEvaluationConfig } from '~~/server/utils/features/provider'
import { count, desc, eq, or, sql } from 'drizzle-orm'
import { ADMIN_USERS_PAGE_SIZE } from '#shared/utils/features/admin-schemas'
import { STORAGE_PLAN_PRESETS } from '#shared/utils/storage-plan'
import * as schema from '~~/server/db/schema'
import { containsText } from '~~/server/utils/db/like'
import { isPersonalKnowledgeItemSql } from '~~/server/utils/knowledge/quota'
import { readRolesByUser } from '~~/server/utils/features/admin-queries'
import { isEnvAdminEmail } from '~~/server/utils/features/evaluate'
import {
  findUserByProviderUserId,
  isProviderUserId,
} from '~~/server/utils/site/provider-user-id'
import { getUserStorageBreakdown } from '~~/server/utils/storage/usage'

type AdminUsersDatabase = ReturnType<typeof useDb>

const MILLISECONDS_PER_SECOND = 1000
const SIGN_IN_METHODS: readonly AdminUserSignInMethod[] = [
  'credential',
  'google',
  'github',
]

export function toDay(date: Date | null | undefined): string | null {
  if (!date || Number.isNaN(date.getTime())) {
    return null
  }

  return date.toISOString().slice(0, 10)
}

function toUnixSeconds(date: Date | null | undefined): number | null {
  return date ? Math.floor(date.getTime() / MILLISECONDS_PER_SECOND) : null
}

/**
 * An id that a provider names in a report about a key of the site finds its
 * account (BES-803). A deleted account cannot be found.
 */
async function buildProviderUserFilter(db: AdminUsersDatabase, value: string) {
  const users = await db.select({ id: schema.users.id }).from(schema.users)
  const userId = await findUserByProviderUserId(
    value,
    users.map(({ id }) => id),
  )

  return userId === null ? sql`0` : eq(schema.users.id, userId)
}

async function buildUserFilter(
  db: AdminUsersDatabase,
  query: string | undefined,
) {
  const text = query?.trim()

  if (!text) {
    return undefined
  }

  if (isProviderUserId(text)) {
    return await buildProviderUserFilter(db, text)
  }

  const conditions = [
    containsText(schema.users.email, text),
    containsText(schema.users.name, text),
  ]

  if (/^\d+$/.test(text)) {
    const id = Number(text)

    if (Number.isSafeInteger(id)) {
      conditions.push(sql`${schema.users.id} = ${id}`)
    }
  }

  return or(...conditions)
}

/**
 * One page of accounts, newest first. `ORDER BY id DESC` walks the rowid,
 * so the page costs `offset + pageSize` rows; the total is a live
 * `COUNT(*)` over the same filter.
 */
export async function listAdminUsers(
  db: AdminUsersDatabase,
  input: { page: number, query?: string },
  config: Pick<FeatureEvaluationConfig, 'adminEmails'>,
): Promise<AdminUserList> {
  const filter = await buildUserFilter(db, input.query)
  const offset = (input.page - 1) * ADMIN_USERS_PAGE_SIZE
  const [rows, totals] = await db.batch([
    db
      .select({
        id: schema.users.id,
        email: schema.users.email,
        name: schema.users.name,
        createdAt: schema.users.createdAt,
        emailVerified: schema.users.emailVerified,
        tier: schema.storages.tier,
      })
      .from(schema.users)
      .leftJoin(schema.storages, eq(schema.storages.userId, schema.users.id))
      .where(filter)
      .orderBy(desc(schema.users.id))
      .limit(ADMIN_USERS_PAGE_SIZE)
      .offset(offset),
    db
      .select({ total: count() })
      .from(schema.users)
      .where(filter),
  ])
  const total = totals[0]?.total ?? 0
  const roles = await readRolesByUser(db, rows.map((row) => {
    return row.id
  }))

  return {
    page: input.page,
    pageSize: ADMIN_USERS_PAGE_SIZE,
    pageCount: Math.max(1, Math.ceil(total / ADMIN_USERS_PAGE_SIZE)),
    total,
    users: rows.map((row) => {
      return {
        id: row.id,
        email: row.email,
        name: row.name,
        createdDay: toDay(row.createdAt) ?? '',
        emailVerified: row.emailVerified === true,
        tier: row.tier === 'vip' ? 'vip' : 'free',
        roles: roles.get(row.id) ?? [],
        isEnvAdmin: row.emailVerified === true
          && isEnvAdminEmail(row.email, config),
      }
    }),
  }
}

interface CountsRow {
  chats: number
  chats_in_projects: number
  shared_chats: number
  last_activity_at: number | null
  projects: number
  artifacts: number
  artifact_share_links: number
  documents: number
  skills: number
  connectors: number
  connectors_enabled: number
  memory_entries: number
  knowledge_items: number
  research_jobs: number
  connected_apps: number
  feedback: number
  google_connections: number
  passkeys: number
  push_subscriptions: number
}

function buildCountsStatement(userId: number, nowSeconds: number) {
  return sql`select
    (select count(*) from chats where user_id = ${userId}) as chats,
    (select count(*) from chats
      where user_id = ${userId} and project_id is not null)
      as chats_in_projects,
    (select count(*) from chats
      where user_id = ${userId} and shared = 1) as shared_chats,
    (select max(activity_at) from chats where user_id = ${userId})
      as last_activity_at,
    (select count(*) from projects where user_id = ${userId}) as projects,
    (select count(*) from artifacts
      where user_id = ${userId} and takedown_at is null) as artifacts,
    (select count(*) from artifact_shares
      where user_id = ${userId}
        and revoked_at is null
        and takedown_at is null
        and (expires_at is null or expires_at > ${nowSeconds}))
      as artifact_share_links,
    (select count(*) from documents where user_id = ${userId}) as documents,
    (select count(*) from skills where user_id = ${userId}) as skills,
    (select count(*) from connectors where user_id = ${userId})
      as connectors,
    (select count(*) from connectors
      where user_id = ${userId} and enabled = 1) as connectors_enabled,
    (select count(*) from memory_entries where user_id = ${userId})
      as memory_entries,
    (select count(*) from project_knowledge_items as counted
      where counted.user_id = ${userId}
        and ${isPersonalKnowledgeItemSql(sql`counted.project_id`)})
      as knowledge_items,
    (select count(*) from research_jobs where user_id = ${userId})
      as research_jobs,
    (select count(*) from oauth_consents where user_id = ${userId})
      as connected_apps,
    (select count(*) from feedback where user_id = ${userId}) as feedback,
    (select count(*) from google_connections where user_id = ${userId})
      as google_connections,
    (select count(*) from passkeys where user_id = ${userId}) as passkeys,
    (select count(*) from push_subscriptions where user_id = ${userId})
      as push_subscriptions`
}

function readCount(row: CountsRow | undefined, key: keyof CountsRow) {
  return Number(row?.[key] ?? 0)
}

function toCounts(
  row: CountsRow | undefined,
  keyProviders: string[],
): AdminUserCounts {
  return {
    chats: readCount(row, 'chats'),
    chatsInProjects: readCount(row, 'chats_in_projects'),
    sharedChats: readCount(row, 'shared_chats'),
    projects: readCount(row, 'projects'),
    artifacts: readCount(row, 'artifacts'),
    artifactShareLinks: readCount(row, 'artifact_share_links'),
    documents: readCount(row, 'documents'),
    skills: readCount(row, 'skills'),
    connectors: readCount(row, 'connectors'),
    connectorsEnabled: readCount(row, 'connectors_enabled'),
    memoryEntries: readCount(row, 'memory_entries'),
    knowledgeItems: readCount(row, 'knowledge_items'),
    researchJobs: readCount(row, 'research_jobs'),
    connectedApps: readCount(row, 'connected_apps'),
    feedback: readCount(row, 'feedback'),
    googleConnected: readCount(row, 'google_connections') > 0,
    keyProviders,
  }
}

function toSignInMethods(providerIds: string[]): AdminUserSignInMethod[] {
  return SIGN_IN_METHODS.filter((method) => {
    return providerIds.includes(method)
  })
}

function toSensitiveConsent(settings: {
  sensitiveContentConsentAt: Date | null
  sensitiveContentConsentWithdrawnAt: Date | null
} | undefined): 'given' | 'withdrawn' | 'none' {
  if (!settings?.sensitiveContentConsentAt) {
    return settings?.sensitiveContentConsentWithdrawnAt ? 'withdrawn' : 'none'
  }

  const withdrawnAt = settings.sensitiveContentConsentWithdrawnAt

  if (withdrawnAt && withdrawnAt >= settings.sensitiveContentConsentAt) {
    return 'withdrawn'
  }

  return 'given'
}

/**
 * Stored plan of an account, or the Free defaults when it has no
 * `storages` row yet. Never inserts a row: reading a user page must not
 * write.
 */
export async function readStoragePlanRow(
  db: Pick<AdminUsersDatabase, 'select'>,
  userId: number,
) {
  const [row] = await db
    .select({
      tier: schema.storages.tier,
      storage: schema.storages.storage,
      maxFilesPerMessage: schema.storages.maxFilesPerMessage,
      maxMessageFilesBytes: schema.storages.maxMessageFilesBytes,
      fileRetentionDays: schema.storages.fileRetentionDays,
      imageTransformLimitTotal: schema.storages.imageTransformLimitTotal,
      imageTransformUsedTotal: schema.storages.imageTransformUsedTotal,
      updatedAt: schema.storages.updatedAt,
    })
    .from(schema.storages)
    .where(eq(schema.storages.userId, userId))
    .limit(1)

  if (!row) {
    return {
      hasRow: false,
      plan: { ...STORAGE_PLAN_PRESETS.free },
      imageTransformUsedTotal: 0,
      updatedAt: null,
      stored: null,
    }
  }

  const tier = row.tier === 'vip' ? 'vip' : 'free'
  const plan: StoragePlan = {
    tier,
    storageBytes: row.storage,
    maxFilesPerMessage: row.maxFilesPerMessage,
    maxMessageFilesBytes: row.maxMessageFilesBytes,
    fileRetentionDays: tier === 'vip'
      ? null
      : row.fileRetentionDays ?? STORAGE_PLAN_PRESETS.free.fileRetentionDays,
    imageTransformLimitTotal: row.imageTransformLimitTotal,
  }

  return {
    hasRow: true,
    plan,
    imageTransformUsedTotal: row.imageTransformUsedTotal,
    updatedAt: toUnixSeconds(row.updatedAt),
    stored: {
      tier: row.tier,
      storage: row.storage,
      maxFilesPerMessage: row.maxFilesPerMessage,
      maxMessageFilesBytes: row.maxMessageFilesBytes,
      fileRetentionDays: row.fileRetentionDays,
      imageTransformLimitTotal: row.imageTransformLimitTotal,
      updatedAt: row.updatedAt,
    },
  }
}

/**
 * Everything the admin user page shows about one account: account facts,
 * consent state, onboarding days, the stored plan and storage use, feature
 * access and counts. No content, titles, tokens, IPs or Google data.
 * Returns `null` when the account does not exist.
 */
export async function getAdminUserDetail(
  db: AdminUsersDatabase,
  userId: number,
  config: Pick<FeatureEvaluationConfig, 'adminEmails'> & {
    hardMaxStorageBytes: number
  },
  now: Date = new Date(),
): Promise<AdminUserDetail | null> {
  const [user] = await db
    .select({
      id: schema.users.id,
      email: schema.users.email,
      name: schema.users.name,
      createdAt: schema.users.createdAt,
      emailVerified: schema.users.emailVerified,
      lastLoginMethod: schema.users.lastLoginMethod,
      twoFactorEnabled: schema.users.twoFactorEnabled,
    })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .limit(1)

  if (!user) {
    return null
  }

  const nowSeconds = Math.floor(now.getTime() / MILLISECONDS_PER_SECOND)
  const [
    accountRows,
    settingsRows,
    milestoneRows,
    keyRows,
    roleRows,
    grantRows,
    optInRows,
    optOutRows,
    deliveryRows,
  ] = await db.batch([
    db
      .select({ providerId: schema.accounts.providerId })
      .from(schema.accounts)
      .where(eq(schema.accounts.userId, userId)),
    db
      .select({
        termsVersion: schema.userSettings.termsVersion,
        termsAcceptedAt: schema.userSettings.termsAcceptedAt,
        ageConfirmedAt: schema.userSettings.ageConfirmedAt,
        sensitiveContentConsentAt:
          schema.userSettings.sensitiveContentConsentAt,
        sensitiveContentConsentWithdrawnAt:
          schema.userSettings.sensitiveContentConsentWithdrawnAt,
        dismissedLegalNoticeIds: schema.userSettings.dismissedLegalNoticeIds,
      })
      .from(schema.userSettings)
      .where(eq(schema.userSettings.userId, userId))
      .limit(1),
    db
      .select({
        event: schema.userActivationEvents.event,
        createdAt: schema.userActivationEvents.createdAt,
      })
      .from(schema.userActivationEvents)
      .where(eq(schema.userActivationEvents.userId, userId)),
    db
      .select({ provider: schema.keys.provider })
      .from(schema.keys)
      .where(eq(schema.keys.userId, userId)),
    db
      .select({ id: schema.userRoles.id, role: schema.userRoles.role })
      .from(schema.userRoles)
      .where(eq(schema.userRoles.userId, userId)),
    db
      .select({
        id: schema.featureGrants.id,
        flag: schema.featureGrants.flag,
        effect: schema.featureGrants.effect,
        variant: schema.featureGrants.variant,
        expiresAt: schema.featureGrants.expiresAt,
        reason: schema.featureGrants.reason,
      })
      .from(schema.featureGrants)
      .where(eq(schema.featureGrants.userId, userId))
      .orderBy(schema.featureGrants.flag),
    db
      .select({
        flag: schema.featureOptIns.flag,
        optedInAt: schema.featureOptIns.optedInAt,
        optedOutAt: schema.featureOptIns.optedOutAt,
      })
      .from(schema.featureOptIns)
      .where(eq(schema.featureOptIns.userId, userId))
      .orderBy(schema.featureOptIns.flag),
    db
      .select({ createdAt: schema.legalNoticeEmailOptOuts.createdAt })
      .from(schema.legalNoticeEmailOptOuts)
      .where(eq(schema.legalNoticeEmailOptOuts.userId, userId))
      .limit(1),
    db
      .select({
        noticeId: schema.legalNoticeDeliveries.noticeId,
        status: schema.legalNoticeDeliveries.status,
        sentAt: schema.legalNoticeDeliveries.sentAt,
        createdAt: schema.legalNoticeDeliveries.createdAt,
      })
      .from(schema.legalNoticeDeliveries)
      .where(eq(schema.legalNoticeDeliveries.userId, userId))
      .orderBy(desc(schema.legalNoticeDeliveries.id)),
  ])
  const [countRows, storagePlan, breakdown] = await Promise.all([
    db.all<CountsRow>(buildCountsStatement(userId, nowSeconds)),
    readStoragePlanRow(db, userId),
    getUserStorageBreakdown(userId, db),
  ])
  const counts = countRows[0]
  const settings = settingsRows[0]
  const lastActivityAt = counts?.last_activity_at
    ? new Date(Number(counts.last_activity_at) * MILLISECONDS_PER_SECOND)
    : null
  const keyProviders = [...new Set(keyRows.map((row) => {
    return row.provider
  }))].sort()

  return {
    account: {
      id: user.id,
      email: user.email,
      name: user.name,
      createdDay: toDay(user.createdAt) ?? '',
      lastActiveDay: toDay(lastActivityAt),
      emailVerified: user.emailVerified === true,
      lastLoginMethod: user.lastLoginMethod ?? null,
      signInMethods: toSignInMethods(accountRows.map((row) => {
        return row.providerId
      })),
      twoFactorEnabled: user.twoFactorEnabled === true,
      hasPasskey: readCount(counts, 'passkeys') > 0,
      hasPushSubscription: readCount(counts, 'push_subscriptions') > 0,
      isEnvAdmin: user.emailVerified === true
        && isEnvAdminEmail(user.email, config),
    },
    legal: {
      emailOptOutDay: toDay(optOutRows[0]?.createdAt),
      dismissedNoticeIds: Array.isArray(settings?.dismissedLegalNoticeIds)
        ? settings.dismissedLegalNoticeIds.filter((noticeId) => {
          return typeof noticeId === 'string'
        })
        : [],
      noticeEmails: deliveryRows.map((row) => {
        return {
          noticeId: row.noticeId,
          status: row.status,
          day: toDay(row.sentAt ?? row.createdAt),
        }
      }),
    },
    consents: {
      termsVersion: settings?.termsVersion ?? null,
      termsAcceptedDay: toDay(settings?.termsAcceptedAt),
      ageConfirmed: Boolean(settings?.ageConfirmedAt),
      sensitiveConsent: toSensitiveConsent(settings),
    },
    milestones: milestoneRows
      .map((row) => {
        return { event: row.event, day: toDay(row.createdAt) ?? '' }
      })
      .sort((left, right) => {
        return left.day.localeCompare(right.day)
          || left.event.localeCompare(right.event)
      }),
    storage: {
      hasRow: storagePlan.hasRow,
      plan: storagePlan.plan,
      imageTransformUsedTotal: storagePlan.imageTransformUsedTotal,
      hardMaxStorageBytes: config.hardMaxStorageBytes,
      usedBytes: breakdown.totalBytes,
      breakdown,
      updatedAt: storagePlan.updatedAt,
    },
    access: {
      roles: roleRows,
      grants: grantRows.map((grant) => {
        return {
          id: grant.id,
          flag: grant.flag,
          effect: grant.effect,
          variant: grant.variant ?? null,
          expiresAt: toUnixSeconds(grant.expiresAt),
          isExpired: Boolean(grant.expiresAt && grant.expiresAt <= now),
          reason: grant.reason ?? null,
        }
      }),
      optIns: optInRows.map((optIn) => {
        return {
          flag: optIn.flag,
          optedIn: Boolean(optIn.optedInAt && (
            !optIn.optedOutAt || optIn.optedOutAt < optIn.optedInAt
          )),
        }
      }),
    },
    counts: toCounts(counts, keyProviders),
  }
}
