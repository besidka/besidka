import type { KeyScope } from '~~/server/utils/keys/resolver'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import { createError } from 'evlog'
import { and, eq } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { decodePublicId } from '~~/server/utils/custom-db-types'
import {
  personalKeyScope,
  spaceKeyScope,
} from '~~/server/utils/keys/resolver'
import { isOpenProject } from '~~/server/utils/projects/access'

type DbClient = ReturnType<typeof useDb>

function isSafePublicId(id: string): boolean {
  try {
    const decoded = decodePublicId(id)

    return Number.isSafeInteger(decoded) && decoded > 0
  } catch {
    return false
  }
}

/**
 * The space of a project that the person can open. No project means the given
 * space, which the caller has checked.
 */
export async function resolveProjectSpace(
  db: DbClient,
  userId: number,
  projectId: string | null | undefined,
  spaceId: SpaceId,
): Promise<SpaceId> {
  if (!projectId) {
    return spaceId
  }

  const project = isSafePublicId(projectId)
    ? await db.query.projects.findFirst({
      where: {
        id: projectId,
        RAW: table => isOpenProject(table, userId),
      },
      columns: { organizationId: true },
    })
    : undefined

  if (!project) {
    throw createError({ message: 'Project not found', status: 404 })
  }

  return project.organizationId
}

/**
 * The keys for work on a memory entry. An entry of a project follows the
 * project, another one its own space. An unknown entry gets the person's own
 * keys, and the caller answers that it does not exist.
 */
export async function resolveMemoryEntryKeyScope(
  db: DbClient,
  userId: number,
  entryId: string,
): Promise<KeyScope> {
  if (!isSafePublicId(entryId)) {
    return personalKeyScope(userId)
  }

  const [row] = await db
    .select({
      projectSpaceId: schema.projects.organizationId,
      spaceId: schema.memoryEntries.organizationId,
    })
    .from(schema.memoryEntries)
    .leftJoin(
      schema.projects,
      eq(schema.projects.id, schema.memoryEntries.projectId),
    )
    .where(and(
      eq(schema.memoryEntries.id, entryId),
      eq(schema.memoryEntries.userId, userId),
    ))
    .limit(1)

  return spaceKeyScope(
    userId,
    row?.projectSpaceId ?? row?.spaceId ?? null,
    'memory',
  )
}

/** The space that these keys belong to. */
export function keyScopeSpaceId(scope: KeyScope): SpaceId {
  return scope.space.type === 'organization'
    ? scope.space.organizationId
    : null
}
