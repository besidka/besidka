import type { SQL } from 'drizzle-orm'
import type { SpaceSharePerson } from '#shared/types/space-sharing.d'
import type { SpaceShareKind } from '#shared/utils/space-sharing'
import type { SpaceShareRow } from '~~/server/utils/space-shares/access'
import { and, asc, eq, sql } from 'drizzle-orm'
import { createError } from 'evlog'
import { SPACE_SHARE_PEOPLE_LIMIT } from '#shared/utils/space-sharing'
import * as schema from '~~/server/db/schema'
import {
  assertFeatureGroupAllowed,
  loadOrganizationPolicy,
} from '~~/server/utils/organizations/policy'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'
import { findMemberByEmail } from '~~/server/utils/spaces/membership'

/**
 * The chosen people of a share, the same for a chat (BES-825), an artifact
 * and a document (BES-826).
 */

type DbClient = ReturnType<typeof useDb>

const { organizationMembers, spaceSharePeople, spaceShares, users } = schema

export async function assertSharingAllowed(
  db: DbClient,
  organizationId: number,
): Promise<void> {
  assertFeatureGroupAllowed(
    await loadOrganizationPolicy(db, organizationId),
    'project-sharing',
  )
}

export async function listSharePeople(
  db: DbClient,
  share: SpaceShareRow,
): Promise<SpaceSharePerson[]> {
  const rows = await db
    .select({
      id: spaceSharePeople.id,
      name: users.name,
      email: users.email,
    })
    .from(spaceSharePeople)
    .innerJoin(users, eq(users.id, spaceSharePeople.userId))
    .innerJoin(organizationMembers, and(
      eq(organizationMembers.organizationId, share.organizationId),
      eq(organizationMembers.userId, spaceSharePeople.userId),
    ))
    .where(eq(spaceSharePeople.shareId, share.id))
    .orderBy(asc(sql`${users.name} collate nocase`), asc(spaceSharePeople.id))
    .limit(SPACE_SHARE_PEOPLE_LIMIT)

  return rows.map(row => ({ ...row, id: String(row.id) }))
}

export async function requireNewPerson(
  db: DbClient,
  userId: number,
  shared: { kind: SpaceShareKind, organizationId: number },
  email: string,
): Promise<{ id: number, name: string }> {
  const person = await findMemberByEmail(db, shared.organizationId, email)

  if (!person) {
    throw createError({
      message: 'No member of the organization has this address',
      status: 404,
      why: `Only members of the organization can open a shared ${shared.kind}.`,
      fix: 'Check the address, or ask an owner or admin to invite the person.',
    })
  }

  if (person.id === userId) {
    throw createError({
      message: 'This is your own address',
      status: 409,
      why: `You can always open your own ${shared.kind}.`,
    })
  }

  return person
}

/** Still a share of this person, who is still a member. */
export function isOwnShare(shareId: string, userId: number): SQL | undefined {
  return and(
    eq(spaceShares.id, shareId),
    eq(spaceShares.userId, userId),
    isInReachableSpace(spaceShares),
  )
}

export function insertPerson(
  db: DbClient,
  shareId: string,
  userId: number,
  personId: number,
) {
  const now = Math.floor(Date.now() / 1000)

  return db.run(sql`
    insert into ${spaceSharePeople} (
      share_id, organization_id, user_id, created_at, updated_at
    )
    select ${spaceShares.id}, ${spaceShares.organizationId}, ${personId},
      ${now}, ${now}
    from ${spaceShares}
    where ${isOwnShare(shareId, userId)}
      and exists (
        select 1 from ${organizationMembers}
        where ${organizationMembers.organizationId}
          = ${spaceShares.organizationId}
          and ${organizationMembers.userId} = ${personId}
      )
      and (
        select count(*) from ${spaceSharePeople}
        where ${spaceSharePeople.shareId} = ${spaceShares.id}
      ) < ${SPACE_SHARE_PEOPLE_LIMIT}
    on conflict (share_id, user_id) do nothing
  `)
}

export async function assertPersonAdded(
  db: DbClient,
  shareId: string,
  personId: number,
): Promise<void> {
  const [row] = await db
    .select({ id: spaceSharePeople.id })
    .from(spaceSharePeople)
    .where(and(
      eq(spaceSharePeople.shareId, shareId),
      eq(spaceSharePeople.userId, personId),
    ))
    .limit(1)

  if (!row) {
    throw createError({
      message: 'The person was not added',
      status: 409,
      why: `It can be shared with ${SPACE_SHARE_PEOPLE_LIMIT} chosen people, `
        + 'and somebody may have left just now.',
      fix: 'Reload the page and try again.',
    })
  }
}

/** The person loses access at once. The author can add them again. */
export async function removeSharePerson(
  db: DbClient,
  shared: { kind: SpaceShareKind, share: SpaceShareRow | null },
  personId: string,
): Promise<void> {
  const { kind, share } = shared
  const removed = share && /^[1-9]\d{0,14}$/.test(personId)
    ? await db.delete(spaceSharePeople)
      .where(and(
        eq(spaceSharePeople.id, Number(personId)),
        eq(spaceSharePeople.shareId, share.id),
      ))
      .returning({ id: spaceSharePeople.id })
    : []

  if (removed.length === 0) {
    throw createError({
      message: `The ${kind} is not shared with this person any more`,
      status: 404,
    })
  }
}
