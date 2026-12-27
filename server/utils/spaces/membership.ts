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
