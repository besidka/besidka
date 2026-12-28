import type {
  OrganizationKeyEventItem,
  OrganizationKeyItem,
} from '#shared/types/organization-keys.d'
import type {
  OrganizationKeyAction,
  OrganizationKeyProviderId,
} from '#shared/utils/organization-keys'
import type { SQL } from 'drizzle-orm'
import {
  and, desc, eq, exists, isNotNull, isNull, ne, notExists, or, sql,
} from 'drizzle-orm'
import {
  ORGANIZATION_KEY_EVENTS_LIMIT,
  ORGANIZATION_KEY_PROVIDERS,
} from '#shared/utils/organization-keys'
import * as schema from '~~/server/db/schema'

/**
 * Saves, deletes and lists the keys of organizations (BES-762). It never
 * decrypts one: `server/utils/keys/resolver.ts` does that. Every change goes
 * into one batch with its record, so there is no change without a record.
 */

type DbClient = ReturnType<typeof useDb>

export interface OrganizationKeyChange {
  organizationId: number
  actorUserId: number
}

const {
  organizationKeyEvents,
  organizationKeys,
  organizations,
  skillOrganizationCopies,
} = schema

/**
 * Adds the record if `condition` holds at the moment of the change, and the
 * organization still exists. It goes before the change in the batch.
 */
function recordEvent(
  db: DbClient,
  change: OrganizationKeyChange,
  event: {
    action: OrganizationKeyAction | SQL<OrganizationKeyAction>
    provider: OrganizationKeyProviderId | null
  },
  condition?: SQL,
) {
  return db.insert(organizationKeyEvents).select(db
    .select({
      id: sql<number>`null`.as('id'),
      createdAt: sql<Date>`unixepoch()`.as('created_at'),
      organizationId: organizations.id,
      actorUserId: sql<number>`${change.actorUserId}`.as('actor_user_id'),
      action: sql<OrganizationKeyAction>`${event.action}`.as('action'),
      provider: sql<OrganizationKeyProviderId | null>`${event.provider}`
        .as('provider'),
    })
    .from(organizations)
    .where(and(eq(organizations.id, change.organizationId), condition)))
}

function selectKey(
  db: DbClient,
  organizationId: number,
  provider: OrganizationKeyProviderId,
  condition?: SQL,
) {
  return db
    .select({ id: organizationKeys.id })
    .from(organizationKeys)
    .where(and(
      eq(organizationKeys.organizationId, organizationId),
      eq(organizationKeys.provider, provider),
      condition,
    ))
}

export async function listOrganizationKeys(
  db: DbClient,
  organizationId: number,
): Promise<OrganizationKeyItem[]> {
  const rows = await db
    .select({
      provider: organizationKeys.provider,
      paidTierConfirmedAt: organizationKeys.paidTierConfirmedAt,
    })
    .from(organizationKeys)
    .where(eq(organizationKeys.organizationId, organizationId))

  return ORGANIZATION_KEY_PROVIDERS.map((provider) => {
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

export async function readOrganizationKeySettings(
  db: DbClient,
  organizationId: number,
): Promise<{ isMemberKeyAllowed: boolean, isSiteKeyAllowed: boolean }> {
  const [row] = await db
    .select({
      allowsMemberKeys: organizations.allowsMemberKeys,
      allowsSiteKeys: organizations.allowsSiteKeys,
    })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1)

  return {
    isMemberKeyAllowed: row?.allowsMemberKeys === true,
    isSiteKeyAllowed: row?.allowsSiteKeys === true,
  }
}

/**
 * Saves a key, already encrypted, over the one before it. The confirmation
 * of the paid Gemini tier belongs to the old key, so it goes.
 */
export async function saveOrganizationKey(
  db: DbClient,
  change: OrganizationKeyChange,
  key: { provider: OrganizationKeyProviderId, encryptedApiKey: string },
): Promise<void> {
  const { organizationId } = change
  const now = new Date()
  const savedKey = selectKey(db, organizationId, key.provider)

  await db.batch([
    recordEvent(db, change, {
      action: sql<OrganizationKeyAction>`
        case when ${exists(savedKey)} then 'replaced' else 'created' end
      `,
      provider: key.provider,
    }),
    db
      .insert(organizationKeys)
      .values({
        organizationId,
        provider: key.provider,
        apiKey: key.encryptedApiKey,
      })
      .onConflictDoUpdate({
        target: [organizationKeys.organizationId, organizationKeys.provider],
        set: {
          apiKey: key.encryptedApiKey,
          paidTierConfirmedAt: null,
          updatedAt: now,
        },
      }),
  ])
}

/** False when there was no key to delete. */
export async function deleteOrganizationKey(
  db: DbClient,
  change: OrganizationKeyChange,
  provider: OrganizationKeyProviderId,
): Promise<boolean> {
  const { organizationId } = change
  const [, deleted] = await db.batch([
    recordEvent(
      db,
      change,
      { action: 'deleted', provider },
      exists(selectKey(db, organizationId, provider)),
    ),
    db
      .delete(organizationKeys)
      .where(and(
        eq(organizationKeys.organizationId, organizationId),
        eq(organizationKeys.provider, provider),
      ))
      .returning({ id: organizationKeys.id }),
  ])

  return deleted.length > 0
}

/**
 * Records or withdraws the statement that the Gemini key is on a project
 * with billing. Confirming again keeps the first time. False without a key.
 */
export async function setOrganizationGeminiPaidTier(
  db: DbClient,
  change: OrganizationKeyChange,
  isConfirmed: boolean,
): Promise<boolean> {
  const { organizationId } = change
  const isDifferent = isConfirmed
    ? isNull(organizationKeys.paidTierConfirmedAt)
    : isNotNull(organizationKeys.paidTierConfirmedAt)

  await db.batch([
    recordEvent(
      db,
      change,
      {
        action: isConfirmed ? 'paid-tier-confirmed' : 'paid-tier-withdrawn',
        provider: 'google',
      },
      exists(selectKey(db, organizationId, 'google', isDifferent)),
    ),
    db
      .update(organizationKeys)
      .set({ paidTierConfirmedAt: isConfirmed ? new Date() : null })
      .where(and(
        eq(organizationKeys.organizationId, organizationId),
        eq(organizationKeys.provider, 'google'),
        isDifferent,
      )),
  ])

  const [key] = await selectKey(db, organizationId, 'google').limit(1)

  return key !== undefined
}

/** Whether members may use their own keys where the organization has none. */
export async function setOrganizationMemberKeys(
  db: DbClient,
  change: OrganizationKeyChange,
  isAllowed: boolean,
): Promise<void> {
  const isDifferent = sql`coalesce(${organizations.allowsMemberKeys}, 0)
    <> ${isAllowed ? 1 : 0}`

  await db.batch([
    recordEvent(
      db,
      change,
      {
        action: isAllowed ? 'member-keys-allowed' : 'member-keys-blocked',
        provider: null,
      },
      isDifferent,
    ),
    db
      .update(organizations)
      .set({ allowsMemberKeys: isAllowed })
      .where(eq(organizations.id, change.organizationId)),
  ])
}

/** Whether chats here may run on a key of the site (BES-800). */
export async function setOrganizationSiteKeys(
  db: DbClient,
  change: OrganizationKeyChange,
  isAllowed: boolean,
): Promise<void> {
  const isDifferent = sql`coalesce(${organizations.allowsSiteKeys}, 0)
    <> ${isAllowed ? 1 : 0}`

  await db.batch([
    recordEvent(
      db,
      change,
      {
        action: isAllowed ? 'site-keys-allowed' : 'site-keys-blocked',
        provider: null,
      },
      isDifferent,
    ),
    db
      .update(organizations)
      .set({ allowsSiteKeys: isAllowed })
      .where(eq(organizations.id, change.organizationId)),
  ])
}

export async function listOrganizationKeyEvents(
  db: DbClient,
  organizationId: number,
): Promise<OrganizationKeyEventItem[]> {
  const rows = await db
    .select({
      id: organizationKeyEvents.id,
      action: organizationKeyEvents.action,
      provider: organizationKeyEvents.provider,
      createdAt: organizationKeyEvents.createdAt,
      actorName: schema.users.name,
    })
    .from(organizationKeyEvents)
    .leftJoin(
      schema.users,
      eq(schema.users.id, organizationKeyEvents.actorUserId),
    )
    .where(eq(organizationKeyEvents.organizationId, organizationId))
    .orderBy(desc(organizationKeyEvents.id))
    .limit(ORGANIZATION_KEY_EVENTS_LIMIT)

  return rows.map((row) => {
    return {
      ...row,
      id: String(row.id),
      createdAt: row.createdAt.toISOString(),
    }
  })
}

/**
 * False for the Anthropic key while a copy of a member's skill is still in its
 * workspace, because only this key can delete the copy (BES-794). The hourly
 * sweep deletes the copies, or gives them up after a week, and then the key.
 */
function isNotNeededForSkillCopies(db: DbClient) {
  return or(
    ne(organizationKeys.provider, 'anthropic'),
    notExists(db
      .select({ id: skillOrganizationCopies.id })
      .from(skillOrganizationCopies)
      .where(eq(
        skillOrganizationCopies.organizationId,
        organizationKeys.organizationId,
      ))),
  )
}

/**
 * For the batch that deletes an organization. Nobody can use a key that stays
 * for the copies of skills, because every other read asks for a membership.
 */
export function deleteKeysOfOrganization(
  db: DbClient,
  organizationId: number,
) {
  return [
    db.delete(organizationKeys)
      .where(and(
        eq(organizationKeys.organizationId, organizationId),
        isNotNeededForSkillCopies(db),
      )),
    db.delete(organizationKeyEvents)
      .where(eq(organizationKeyEvents.organizationId, organizationId)),
  ] as const
}

/**
 * Deletes the keys of organizations that are gone, such as one that was
 * saved in the same second as the deletion, or one that was kept for the
 * copies of skills. Returns how many it deleted.
 */
export async function deleteOrphanedOrganizationKeys(
  db: DbClient,
): Promise<number> {
  const [keys] = await db.batch([
    db.delete(organizationKeys)
      .where(and(
        notExists(db
          .select({ id: organizations.id })
          .from(organizations)
          .where(eq(organizations.id, organizationKeys.organizationId))),
        isNotNeededForSkillCopies(db),
      ))
      .returning({ id: organizationKeys.id }),
    db.delete(organizationKeyEvents)
      .where(notExists(db
        .select({ id: organizations.id })
        .from(organizations)
        .where(eq(organizations.id, organizationKeyEvents.organizationId)))),
  ])

  return keys.length
}

/** The organization keeps the record without the person. */
export async function anonymizeOrganizationKeyEvents(
  db: DbClient,
  userId: number,
): Promise<void> {
  await db
    .update(organizationKeyEvents)
    .set({ actorUserId: null })
    .where(eq(organizationKeyEvents.actorUserId, userId))
}
