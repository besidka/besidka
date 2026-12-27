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
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

function isSafePublicId(id: string): boolean {
  try {
    const decoded = decodePublicId(id)

    return Number.isSafeInteger(decoded) && decoded > 0
  } catch {
    return false
  }
}

/** The space of a project of this person. No project means the personal one. */
export async function resolveProjectSpace(
  db: DbClient,
  userId: number,
  projectId: string | null | undefined,
): Promise<SpaceId> {
  if (!projectId) {
    return null
  }

  const project = isSafePublicId(projectId)
    ? await db.query.projects.findFirst({
      where: { id: projectId, userId, RAW: isInReachableSpace },
      columns: { organizationId: true },
    })
    : undefined

  if (!project) {
    throw createError({ message: 'Project not found', status: 404 })
  }

  return project.organizationId
}

/**
 * The keys for work on a project outside a chat, such as its memory: those
 * of the space that the project belongs to. No project means the person's
 * own keys.
 */
export async function resolveProjectKeyScope(
  db: DbClient,
  userId: number,
  projectId: string | null | undefined,
): Promise<KeyScope> {
  return spaceKeyScope(
    userId,
    await resolveProjectSpace(db, userId, projectId),
    'memory',
  )
}

/**
 * The keys for work on a memory entry. An entry of a project follows the
 * project. An unknown entry gets the person's own keys, and the caller
 * answers that it does not exist.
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
    .select({ organizationId: schema.projects.organizationId })
    .from(schema.memoryEntries)
    .innerJoin(
      schema.projects,
      eq(schema.projects.id, schema.memoryEntries.projectId),
    )
    .where(and(
      eq(schema.memoryEntries.id, entryId),
      eq(schema.memoryEntries.userId, userId),
    ))
    .limit(1)

  return spaceKeyScope(userId, row?.organizationId ?? null, 'memory')
}
