import type { SQL } from 'drizzle-orm'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type {
  ProviderCopyStore,
  ProviderSkillDeleteOutcome,
} from '~~/server/utils/skills/provider-upload'
import {
  and, asc, eq, isNotNull, isNull, lt, notExists, or, sql,
} from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import {
  listKeyProviders,
  organizationKeyScope,
  readApiKey,
  readOrganizationKeyToEndWork,
  spaceKeyScope,
} from '~~/server/utils/keys/resolver'
import {
  deleteProviderSkill,
  readProviderSkillPresence,
} from '~~/server/utils/skills/provider-upload'

/**
 * The copies of the members' skills in the Anthropic workspace of an
 * organization (BES-794). A member's send uses only the copies of their own
 * skills, and nothing here gives the name of a skill to anybody else: a
 * change of the key reports a number. See section 7 of `docs/skills.md`.
 */

type DbClient = ReturnType<typeof useDb>
type OrganizationCopyRow
  = typeof schema.skillOrganizationCopies.$inferSelect

/** Whose copies must go. One field at least, all of them must match. */
export type OrganizationCopyOwner
  = | { organizationId: number, userId?: number, skillId?: undefined }
    | { organizationId?: number, userId: number, skillId?: string }

export interface OrganizationCopyRemoval {
  deleted: number
  /** Copies that the hourly sweep tries again. */
  left: number
}

export interface OrganizationCopySweep extends OrganizationCopyRemoval {
  /** Copies that a week of tries did not delete. */
  expired: number
}

/** Ends the title of a copy, so that a manager of the key can find it. */
const COPY_TITLE_SUFFIX = ' (Besidka)'
const PARALLEL_REQUESTS = 4
const REMOVAL_BUDGET_MS = 20_000
const SWEEP_MAX_COPIES = 50
/** After it the copy is left to the people who manage the workspace. */
const RETRY_PERIOD_MS = 7 * 24 * 60 * 60 * 1000

const {
  organizationMembers,
  skillOrganizationCopies: copies,
  skills,
} = schema

function isLiveCopy(skillId: string, organizationId: number) {
  return and(
    eq(copies.skillId, skillId),
    eq(copies.organizationId, organizationId),
    isNull(copies.releasedAt),
  )
}

/**
 * The copies of one member's skills in the workspace of one organization.
 * A copy is saved only while the person is a member and allows the scripts of
 * the skill, in the same statement, and only while the organization still has
 * the key that made it. Otherwise nothing would delete it later.
 */
export function createOrganizationCopyStore(
  db: DbClient,
  userId: number,
  organizationId: number,
): ProviderCopyStore {
  return {
    toDisplayTitle: skillName => `${skillName}${COPY_TITLE_SUFFIX}`,
    async readCopy(skillId) {
      const [copy] = await db
        .select({
          providerSkillId: copies.providerSkillId,
          providerSkillVersion: copies.providerSkillVersion,
          providerUploadedName: copies.providerUploadedName,
          providerDeletedAt: copies.releasedAt,
        })
        .from(copies)
        .where(and(
          isLiveCopy(skillId, organizationId),
          eq(copies.userId, userId),
        ))
        .limit(1)

      return copy ?? null
    },
    async saveCopy(skillId, copy, apiKey) {
      const [saved] = await db
        .insert(copies)
        .select(db
          .select({
            id: sql<number>`null`.as('id'),
            createdAt: sql<Date>`unixepoch()`.as('created_at'),
            updatedAt: sql<Date>`unixepoch()`.as('updated_at'),
            skillId: skills.id,
            userId: skills.userId,
            organizationId: organizationMembers.organizationId,
            providerSkillId: sql<string>`${copy.providerSkillId}`
              .as('provider_skill_id'),
            providerSkillVersion: sql<string>`${copy.providerSkillVersion}`
              .as('provider_skill_version'),
            providerUploadedName: sql<string>`${copy.providerUploadedName}`
              .as('provider_uploaded_name'),
            releasedAt: sql<Date | null>`null`.as('released_at'),
          })
          .from(skills)
          .innerJoin(
            organizationMembers,
            eq(organizationMembers.userId, skills.userId),
          )
          .where(and(
            eq(skills.id, skillId),
            eq(skills.userId, userId),
            eq(skills.allowScripts, true),
            eq(organizationMembers.organizationId, organizationId),
          )))
        .onConflictDoNothing()
        .returning({ id: copies.id })

      if (!saved) {
        return false
      }

      const currentKey = await readApiKey({
        db,
        provider: 'anthropic',
        scope: organizationKeyScope(userId, organizationId),
      })

      if (currentKey === apiKey) {
        return true
      }

      await db.delete(copies).where(eq(copies.id, saved.id))

      return false
    },
    async forgetCopy(skillId, providerSkillId) {
      await db.delete(copies).where(and(
        isLiveCopy(skillId, organizationId),
        eq(copies.providerSkillId, providerSkillId),
      ))
    },
  }
}

/** The key, or null without one and for a key that cannot be decrypted. */
export async function readKeyOfOrganizationCopies(
  db: DbClient,
  organizationId: number,
  logger: LoggerLike,
): Promise<string | null> {
  try {
    return await readOrganizationKeyToEndWork({
      db,
      organizationId,
      provider: 'anthropic',
    })
  } catch (exception) {
    logger.set({
      attributes: {
        skills: { organizationCopies: { key: exceptionSummary(exception) } },
      },
    })

    return null
  }
}

/**
 * Runs `task` for every copy, a few at a time, because a Worker has six open
 * connections. Stops after the time budget and returns the copies that had
 * no turn.
 */
async function forEachCopy(
  rows: OrganizationCopyRow[],
  task: (row: OrganizationCopyRow) => Promise<void>,
): Promise<OrganizationCopyRow[]> {
  const deadline = Date.now() + REMOVAL_BUDGET_MS

  for (let index = 0; index < rows.length; index += PARALLEL_REQUESTS) {
    if (Date.now() > deadline) {
      return rows.slice(index)
    }

    await Promise.all(rows.slice(index, index + PARALLEL_REQUESTS).map(task))
  }

  return []
}

/**
 * Deletes released copies at Anthropic. A copy whose organization has no key
 * any more can never be deleted from here, so its row goes too.
 */
async function deleteReleasedCopies(
  db: DbClient,
  rows: OrganizationCopyRow[],
  logger: LoggerLike,
  fetcher?: typeof fetch,
): Promise<OrganizationCopyRemoval> {
  const removal: OrganizationCopyRemoval = { deleted: 0, left: 0 }
  const keys = new Map<number, string | null>()
  let withoutKey = 0

  for (const organizationId of new Set(rows.map(row => row.organizationId))) {
    keys.set(organizationId, await readKeyOfOrganizationCopies(
      db,
      organizationId,
      logger,
    ))
  }

  const skipped = await forEachCopy(rows, async (row) => {
    const apiKey = keys.get(row.organizationId)
    const outcome: ProviderSkillDeleteOutcome | null = apiKey
      ? await deleteProviderSkill({
        providerSkillId: row.providerSkillId,
        apiKey,
        logger,
        fetcher,
      })
      : null

    if (outcome === 'failed') {
      removal.left += 1
      await db.update(copies)
        .set({ updatedAt: new Date() })
        .where(eq(copies.id, row.id))

      return
    }

    await db.delete(copies).where(eq(copies.id, row.id))

    if (outcome) {
      removal.deleted += 1
    } else {
      withoutKey += 1
    }
  })

  removal.left += skipped.length
  logger.set({
    attributes: {
      skills: { organizationCopies: { ...removal, withoutKey } },
    },
  })

  return removal
}

function isCopyOf(owner: OrganizationCopyOwner): SQL | undefined {
  return and(
    owner.organizationId === undefined
      ? undefined
      : eq(copies.organizationId, owner.organizationId),
    owner.userId === undefined ? undefined : eq(copies.userId, owner.userId),
    owner.skillId === undefined
      ? undefined
      : eq(copies.skillId, owner.skillId),
  )
}

/**
 * Deletes the copies of a skill, of a member who left, or of a whole
 * organization. They are released first, so no send uses them again and the
 * sweep goes on where this call stops. Never throws, because a person leaves
 * and a skill is deleted all the same.
 */
export async function removeOrganizationCopies(input: {
  db: DbClient
  owner: OrganizationCopyOwner
  logger: LoggerLike
  fetcher?: typeof fetch
}): Promise<OrganizationCopyRemoval> {
  const { db, fetcher, logger, owner } = input

  try {
    const rows = await db.update(copies)
      .set({ releasedAt: new Date() })
      .where(and(isCopyOf(owner), isNull(copies.releasedAt)))
      .returning()

    return rows.length > 0
      ? await deleteReleasedCopies(db, rows, logger, fetcher)
      : { deleted: 0, left: 0 }
  } catch (exception) {
    logger.set({
      attributes: {
        skills: { organizationCopies: { error: exceptionSummary(exception) } },
      },
    })

    return { deleted: 0, left: 1 }
  }
}

/**
 * Runs after another Anthropic key, or none, took the place of `oldApiKey`.
 * A copy that the new key sees is in the same workspace and stays. Any other
 * one is deleted with the old key, because no later request could reach it.
 * Returns how many are left at Anthropic for good.
 */
export async function releaseOrganizationCopiesOfKey(input: {
  db: DbClient
  organizationId: number
  oldApiKey: string | null
  newApiKey: string | null
  logger: LoggerLike
  fetcher?: typeof fetch
}): Promise<number> {
  const { db, fetcher, logger, newApiKey, oldApiKey } = input

  if (newApiKey !== null && newApiKey === oldApiKey) {
    return 0
  }

  const rows = await db.select()
    .from(copies)
    .where(eq(copies.organizationId, input.organizationId))
  let left = 0

  async function forget(row: OrganizationCopyRow): Promise<void> {
    await db.delete(copies).where(eq(copies.id, row.id))
  }

  const skipped = await forEachCopy(rows, async (row) => {
    const { providerSkillId } = row
    const presence = newApiKey
      ? await readProviderSkillPresence({
        providerSkillId,
        apiKey: newApiKey,
        logger,
        fetcher,
      })
      : 'missing'

    if (presence === 'present') {
      return
    }

    const outcome = oldApiKey
      ? await deleteProviderSkill({
        providerSkillId,
        apiKey: oldApiKey,
        logger,
        fetcher,
      })
      : 'failed'

    if (outcome !== 'failed') {
      await forget(row)
    } else if (presence === 'missing') {
      left += 1
      await forget(row)
    }
  })

  if (newApiKey === null) {
    for (const row of skipped) {
      await forget(row)
    }
  }

  left += skipped.length

  if (rows.length > 0) {
    logger.set({
      attributes: {
        skills: { organizationKeyChange: { copies: rows.length, left } },
      },
    })
  }

  return left
}

/**
 * For the deletion of an account, after `removeOrganizationCopies`: a copy
 * that Anthropic did not delete yet stays in the queue without the person.
 */
export async function anonymizeOrganizationCopies(
  db: DbClient,
  userId: number,
): Promise<void> {
  await db.update(copies)
    .set({
      userId: null,
      releasedAt: sql`coalesce(${copies.releasedAt}, unixepoch())`,
    })
    .where(eq(copies.userId, userId))
}

/**
 * Hourly: releases the copies whose member or skill is gone, such as one that
 * was uploaded in the same second, and tries the released ones again for a
 * week.
 */
export async function sweepOrganizationCopies(input: {
  db: DbClient
  logger: LoggerLike
  now?: Date
  fetcher?: typeof fetch
}): Promise<OrganizationCopySweep> {
  const { db, fetcher, logger, now = new Date() } = input
  const member = db
    .select({ id: organizationMembers.id })
    .from(organizationMembers)
    .where(and(
      eq(organizationMembers.organizationId, copies.organizationId),
      eq(organizationMembers.userId, copies.userId),
    ))
  const skill = db
    .select({ id: skills.id })
    .from(skills)
    .where(and(
      eq(skills.id, copies.skillId),
      eq(skills.userId, copies.userId),
      eq(skills.allowScripts, true),
    ))

  await db.update(copies)
    .set({ releasedAt: now })
    .where(and(
      isNull(copies.releasedAt),
      or(notExists(member), notExists(skill)),
    ))

  const rows = await db.select()
    .from(copies)
    .where(isNotNull(copies.releasedAt))
    .orderBy(asc(copies.updatedAt))
    .limit(SWEEP_MAX_COPIES)
  const removal = rows.length > 0
    ? await deleteReleasedCopies(db, rows, logger, fetcher)
    : { deleted: 0, left: 0 }
  const expired = await db.delete(copies)
    .where(lt(copies.releasedAt, new Date(now.getTime() - RETRY_PERIOD_MS)))
    .returning({ id: copies.id })

  return { ...removal, expired: expired.length }
}

/** Whether the person can run scripts in a space of an organization. */
export async function hasOrganizationAnthropicKey(
  db: DbClient,
  userId: number,
): Promise<boolean> {
  const memberships = await db
    .select({ organizationId: organizationMembers.organizationId })
    .from(organizationMembers)
    .where(eq(organizationMembers.userId, userId))

  for (const { organizationId } of memberships) {
    const providers = await listKeyProviders({
      db,
      scope: spaceKeyScope(userId, organizationId),
      providers: ['anthropic'],
    })

    if (providers.has('anthropic')) {
      return true
    }
  }

  return false
}
