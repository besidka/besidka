import type { SpaceId } from '~~/server/utils/spaces/filters'
import { and, eq, isNull } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'

/** The check of one row that is already loaded: `isInReachableSpace`. */
export async function isMemberOfSpace(
  db: Pick<ReturnType<typeof useDb>, 'select'>,
  userId: number,
  spaceId: SpaceId,
): Promise<boolean> {
  if (spaceId === null) {
    return true
  }

  const { organizationMembers, organizations } = schema
  const [member] = await db
    .select({ id: organizationMembers.id })
    .from(organizationMembers)
    .innerJoin(
      organizations,
      eq(organizations.id, organizationMembers.organizationId),
    )
    .where(and(
      eq(organizationMembers.organizationId, spaceId),
      eq(organizationMembers.userId, userId),
      isNull(organizations.suspendedAt),
    ))
    .limit(1)

  return member !== undefined
}

/**
 * A member by the exact address of their account, or null. A stranger and an
 * address without an account look the same.
 */
export async function findMemberByEmail(
  db: Pick<ReturnType<typeof useDb>, 'select'>,
  organizationId: number,
  email: string,
): Promise<{ id: number, name: string } | null> {
  const { organizationMembers, users } = schema
  const [person] = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .innerJoin(organizationMembers, and(
      eq(organizationMembers.userId, users.id),
      eq(organizationMembers.organizationId, organizationId),
    ))
    .where(eq(users.email, email.trim().toLowerCase()))
    .limit(1)

  return person ?? null
}
