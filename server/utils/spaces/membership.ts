import type { SpaceId } from '~~/server/utils/spaces/filters'
import { getOrganizationRole } from '~~/server/utils/organizations/access'

/** The check of one row that is already loaded: `isInReachableSpace`. */
export async function isMemberOfSpace(
  db: ReturnType<typeof useDb>,
  userId: number,
  spaceId: SpaceId,
): Promise<boolean> {
  return spaceId === null
    || await getOrganizationRole(db, userId, spaceId) !== null
}
