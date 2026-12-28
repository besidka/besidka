import type { SiteKeyItem } from '#shared/types/site-keys.d'
import type {
  SiteKeyChange,
  SiteKeyProviderId,
} from '#shared/utils/site-keys'
import type { FeatureAdminContext } from '~~/server/utils/features/admin'
import { and, eq, isNotNull, isNull } from 'drizzle-orm'
import { SITE_KEY_PROVIDERS } from '#shared/utils/site-keys'
import * as schema from '~~/server/db/schema'
import {
  buildAuditInsert,
  logFeatureAccess,
} from '~~/server/utils/features/admin'

/**
 * Saves, deletes and lists the keys of the site (BES-799). It never decrypts
 * one: `server/utils/keys/resolver.ts` does that. Every change goes into one
 * batch with its audit row, which names the provider and never the key.
 */

const AUDIT_ACTION = 'site-key.set'

const { siteKeys } = schema

function buildAudit(
  context: FeatureAdminContext,
  provider: SiteKeyProviderId,
  change: SiteKeyChange,
) {
  return buildAuditInsert(context, {
    action: AUDIT_ACTION,
    flag: null,
    targetUserId: null,
    before: null,
    after: { provider, change },
  })
}

function logChange(
  context: FeatureAdminContext,
  provider: SiteKeyProviderId,
  change: SiteKeyChange,
): void {
  logFeatureAccess(context, {
    action: AUDIT_ACTION,
    flag: null,
    targetUserId: null,
    effect: null,
    expiresAt: null,
    siteKey: { provider, change },
  })
}

async function findKey(
  db: Pick<FeatureAdminContext['db'], 'select'>,
  provider: SiteKeyProviderId,
) {
  const [row] = await db
    .select({ paidTierConfirmedAt: siteKeys.paidTierConfirmedAt })
    .from(siteKeys)
    .where(eq(siteKeys.provider, provider))
    .limit(1)

  return row
}

export async function listSiteKeys(
  db: Pick<FeatureAdminContext['db'], 'select'>,
): Promise<SiteKeyItem[]> {
  const rows = await db
    .select({
      provider: siteKeys.provider,
      paidTierConfirmedAt: siteKeys.paidTierConfirmedAt,
    })
    .from(siteKeys)

  return SITE_KEY_PROVIDERS.map((provider) => {
    const row = rows.find(saved => saved.provider === provider)

    return {
      provider,
      hasKey: row !== undefined,
      ...(provider === 'google'
        ? { paidTierConfirmed: Boolean(row?.paidTierConfirmedAt) }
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
  const change = await findKey(db, provider) ? 'replaced' : 'created'

  await db.batch([
    db
      .insert(siteKeys)
      .values({
        provider,
        apiKey: encryptedApiKey,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: siteKeys.provider,
        set: {
          apiKey: encryptedApiKey,
          paidTierConfirmedAt: null,
          updatedAt: now,
        },
      }),
    buildAudit(context, provider, change),
  ])

  logChange(context, provider, change)
}

/** Does nothing when there is no key to delete. */
export async function deleteSiteKey(
  context: FeatureAdminContext,
  provider: SiteKeyProviderId,
): Promise<void> {
  const { db } = context

  if (!await findKey(db, provider)) {
    return
  }

  await db.batch([
    db.delete(siteKeys).where(eq(siteKeys.provider, provider)),
    buildAudit(context, provider, 'deleted'),
  ])

  logChange(context, provider, 'deleted')
}

/**
 * Records or withdraws the statement that the Gemini key is on a project
 * with billing. Confirming again keeps the first time. False without a key.
 */
export async function setSiteGeminiPaidTier(
  context: FeatureAdminContext,
  isConfirmed: boolean,
): Promise<boolean> {
  const { db } = context
  const key = await findKey(db, 'google')

  if (!key) {
    return false
  }

  if (Boolean(key.paidTierConfirmedAt) === isConfirmed) {
    return true
  }

  const now = context.now ?? new Date()
  const change = isConfirmed ? 'paid-tier-confirmed' : 'paid-tier-withdrawn'

  await db.batch([
    db
      .update(siteKeys)
      .set({
        paidTierConfirmedAt: isConfirmed ? now : null,
        updatedAt: now,
      })
      .where(and(
        eq(siteKeys.provider, 'google'),
        isConfirmed
          ? isNull(siteKeys.paidTierConfirmedAt)
          : isNotNull(siteKeys.paidTierConfirmedAt),
      )),
    buildAudit(context, 'google', change),
  ])

  logChange(context, 'google', change)

  return true
}
