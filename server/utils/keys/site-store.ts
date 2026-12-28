import type { SiteKeyItem } from '#shared/types/site-keys.d'
import type {
  SiteKeyChange,
  SiteKeyProviderId,
} from '#shared/utils/site-keys'
import type { FeatureAdminContext } from '~~/server/utils/features/admin'
import type { SQL } from 'drizzle-orm'
import { and, eq, exists, isNotNull, isNull, sql } from 'drizzle-orm'
import { isSiteKeyChange, SITE_KEY_PROVIDERS } from '#shared/utils/site-keys'
import * as schema from '~~/server/db/schema'
import {
  logFeatureAccess,
} from '~~/server/utils/features/admin'
import { refreshSiteSnapshot } from '~~/server/utils/site/snapshot'

/**
 * Saves, deletes and lists the keys of the site (BES-799). It never decrypts
 * one: `server/utils/keys/resolver.ts` does that. Every change goes into one
 * batch with its audit row, which names the provider and never the key.
 */

const AUDIT_ACTION = 'site-key.set'

type DbClient = FeatureAdminContext['db']

const { featureAuditLog, siteKeys } = schema

function selectKey(
  db: DbClient,
  provider: SiteKeyProviderId,
  condition?: SQL,
) {
  return db
    .select({ id: siteKeys.id })
    .from(siteKeys)
    .where(and(eq(siteKeys.provider, provider), condition))
}

/**
 * Adds the audit row if `condition` holds at the moment of the change. It goes
 * before the change in the batch, so two admins at once get the right records.
 */
function recordChange(
  context: FeatureAdminContext,
  provider: SiteKeyProviderId,
  change: SiteKeyChange | SQL<SiteKeyChange>,
  condition?: SQL,
) {
  const { actor, db, now = new Date() } = context

  return db
    .insert(featureAuditLog)
    .select(db
      .select({
        id: sql<number>`null`.as('id'),
        actorUserId: sql<number | null>`${actor.userId}`.as('actor_user_id'),
        actorKind: sql<typeof actor.kind>`${actor.kind}`.as('actor_kind'),
        clientId: sql<string | null>`${actor.clientId ?? null}`
          .as('client_id'),
        action: sql<string>`${AUDIT_ACTION}`.as('action'),
        flag: sql<null>`null`.as('flag'),
        targetUserId: sql<null>`null`.as('target_user_id'),
        targetOrganizationId: sql<null>`null`.as('target_organization_id'),
        before: sql<null>`null`.as('before'),
        after: sql<Record<string, unknown>>`
          json_object('provider', ${provider}, 'change', ${change})
        `.as('after'),
        createdAt: sql<Date>`${Math.floor(now.getTime() / 1000)}`
          .as('created_at'),
      })
      .from(sql`(select 1)`)
      .where(condition))
    .returning({ after: featureAuditLog.after })
}

/** Nothing to log when the change had nothing to do. */
function logChange(
  context: FeatureAdminContext,
  provider: SiteKeyProviderId,
  records: { after: Record<string, unknown> | null }[],
): void {
  const change = records[0]?.after?.change

  if (!isSiteKeyChange(change)) {
    return
  }

  logFeatureAccess(context, {
    action: AUDIT_ACTION,
    flag: null,
    targetUserId: null,
    effect: null,
    expiresAt: null,
    siteKey: { provider, change },
  })
}

/** An offer opens nothing without a key, so what people see changes too. */
async function finishChange(
  context: FeatureAdminContext,
  provider: SiteKeyProviderId,
  records: Parameters<typeof logChange>[2],
): Promise<void> {
  await refreshSiteSnapshot(context)
  logChange(context, provider, records)
}

export async function listSiteKeys(
  db: Pick<FeatureAdminContext['db'], 'select'>,
): Promise<SiteKeyItem[]> {
  const rows = await db
    .select({
      provider: siteKeys.provider,
      paidTierConfirmedAt: siteKeys.paidTierConfirmedAt,
      version: siteKeys.version,
    })
    .from(siteKeys)

  return SITE_KEY_PROVIDERS.map((provider) => {
    const row = rows.find(saved => saved.provider === provider)

    return {
      provider,
      hasKey: row !== undefined,
      ...(provider === 'google'
        ? {
          paidTierConfirmed: Boolean(row?.paidTierConfirmedAt),
          version: row?.version ?? null,
        }
        : {}),
    }
  })
}

/**
 * Saves a key, already encrypted, over the one before it. The confirmation
 * of the paid Gemini tier belongs to the old key, so it goes.
 */
export async function saveSiteKey(
  context: FeatureAdminContext,
  key: { provider: SiteKeyProviderId, encryptedApiKey: string },
): Promise<void> {
  const { db } = context
  const { encryptedApiKey, provider } = key
  const now = context.now ?? new Date()
  const version = crypto.randomUUID()

  const [records] = await db.batch([
    recordChange(context, provider, sql<SiteKeyChange>`
      case when ${exists(selectKey(db, provider))}
        then 'replaced' else 'created' end
    `),
    db
      .insert(siteKeys)
      .values({
        provider,
        apiKey: encryptedApiKey,
        version,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: siteKeys.provider,
        set: {
          apiKey: encryptedApiKey,
          version,
          paidTierConfirmedAt: null,
          updatedAt: now,
        },
      }),
  ])

  await finishChange(context, provider, records)
}

/** Does nothing when there is no key to delete. */
export async function deleteSiteKey(
  context: FeatureAdminContext,
  provider: SiteKeyProviderId,
): Promise<void> {
  const { db } = context

  const [records] = await db.batch([
    recordChange(
      context,
      provider,
      'deleted',
      exists(selectKey(db, provider)),
    ),
    db.delete(siteKeys).where(eq(siteKeys.provider, provider)),
  ])

  await finishChange(context, provider, records)
}

/**
 * Records or withdraws the statement that the Gemini key is on a project
 * with billing, for the key with this `version` alone: another admin may have
 * replaced the key that the page showed. Confirming again keeps the first
 * time.
 */
export async function setSiteGeminiPaidTier(
  context: FeatureAdminContext,
  statement: { isConfirmed: boolean, version: string | null },
): Promise<'saved' | 'missing' | 'replaced'> {
  const { db } = context
  const { isConfirmed, version } = statement
  const now = context.now ?? new Date()
  const isDifferent = and(
    isConfirmed
      ? isNull(siteKeys.paidTierConfirmedAt)
      : isNotNull(siteKeys.paidTierConfirmedAt),
    version === null
      ? isNull(siteKeys.version)
      : eq(siteKeys.version, version),
  )
  const [records] = await db.batch([
    recordChange(
      context,
      'google',
      isConfirmed ? 'paid-tier-confirmed' : 'paid-tier-withdrawn',
      exists(selectKey(db, 'google', isDifferent)),
    ),
    db
      .update(siteKeys)
      .set({
        paidTierConfirmedAt: isConfirmed ? now : null,
        updatedAt: now,
      })
      .where(and(eq(siteKeys.provider, 'google'), isDifferent)),
  ])

  await finishChange(context, 'google', records)

  const [key] = await db
    .select({ version: siteKeys.version })
    .from(siteKeys)
    .where(eq(siteKeys.provider, 'google'))
    .limit(1)

  if (!key) {
    return 'missing'
  }

  return key.version === version ? 'saved' : 'replaced'
}
