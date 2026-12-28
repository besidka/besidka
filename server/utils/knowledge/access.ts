import { createError } from 'evlog'
import { and, eq } from 'drizzle-orm'
import type { RequestEvent } from 'nuxt/server'
import type { ProjectRole } from '#shared/utils/project-sharing'
import * as schema from '~~/server/db/schema'
import {
  decodePublicId,
  encodePublicId,
} from '~~/server/utils/custom-db-types'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import type { KnowledgeItemRow } from '~~/server/utils/knowledge/items'
import { enforceKnowledgeWriteRateLimit } from '~~/server/utils/knowledge/rate-limit'
import type { OpenProject } from '~~/server/utils/projects/access'
import { requireOpenProject } from '~~/server/utils/projects/access'
import type { SpaceId } from '~~/server/utils/spaces/filters'

const MAX_PUBLIC_ID_CHARS = 32

/**
 * Two people can be behind one request to a shared project (BES-823). `userId`
 * owns the project, so every row carries that id. `actorId` is the person who
 * asks: their consent, their limits and their keys count.
 */
export interface KnowledgeProjectScope {
  userId: number
  actorId: number
  /** The person whose folder in R2 has the text, see `projects`. */
  storageUserId: number
  /** The space of the project: its files and keys come from it. */
  organizationId: SpaceId
  projectId: number
  /** The files belong to the organization and count toward its storage. */
  isGiven: boolean
}

export interface KnowledgeProjectAccess extends KnowledgeProjectScope {
  projectPublicId: string
  role: ProjectRole
}

export interface KnowledgeAccessOptions {
  isMutation?: boolean
  /** `edit` for a mutation, else `use`. */
  role?: ProjectRole
}

export interface KnowledgeItemAccess extends KnowledgeProjectAccess {
  itemId: number
  item: KnowledgeItemRow
}

/**
 * Decodes a client-supplied public id into the internal integer id. Returns
 * null for anything that is not the canonical encoding of a positive safe
 * integer (foreign characters, a non-canonical alias, NaN), so a malformed id
 * is a not-found and never reaches a typed query, which would decode it again
 * and could throw mid-statement.
 */
export function decodeKnowledgeEntityId(publicId: unknown): number | null {
  if (
    typeof publicId !== 'string'
    || publicId.length === 0
    || publicId.length > MAX_PUBLIC_ID_CHARS
  ) {
    return null
  }

  try {
    const internalId = decodePublicId(publicId)

    if (!Number.isSafeInteger(internalId) || internalId <= 0) {
      return null
    }

    return encodePublicId(internalId) === publicId ? internalId : null
  } catch (_exception) {
    return null
  }
}

function createProjectNotFoundError() {
  return createError({
    message: 'Project not found',
    status: 404,
    why: 'The project does not exist or belongs to another account',
    fix: 'Open a project from your project list',
  })
}

/**
 * The files of an open project. Null for a colleague while the files still
 * belong to the owner alone, which a shared project never is.
 */
export function toKnowledgeScope(
  project: Pick<
    OpenProject,
    | 'id'
    | 'userId'
    | 'organizationId'
    | 'filesGivenAt'
    | 'knowledgeStorageUserId'
  >,
  actorId: number,
): KnowledgeProjectScope | null {
  const projectId = decodeKnowledgeEntityId(project.id)
  const isGiven = project.organizationId !== null
    && project.filesGivenAt !== null

  if (projectId === null || (!isGiven && project.userId !== actorId)) {
    return null
  }

  return {
    userId: project.userId,
    actorId,
    storageUserId: project.knowledgeStorageUserId ?? project.userId,
    organizationId: project.organizationId,
    projectId,
    isGiven,
  }
}

function createItemNotFoundError() {
  return createError({
    message: 'Knowledge item not found',
    status: 404,
    why: 'The item does not exist in this project',
    fix: 'Refresh the project knowledge list',
  })
}

function readRouteParam(event: RequestEvent, name: string): string {
  const value = getDecodedRouterParams(event)[name]

  return typeof value === 'string' ? value : ''
}

/**
 * Resolves the session user and the project from the route, in that order.
 * An unauthenticated request is a 401, and a missing, malformed or foreign
 * project is a 404 before any caller touches the files or R2. A colleague
 * who may only use the project gets a 403 for a change. The mutating routes
 * pass `isMutation`, which applies the per-user write rate limit right after
 * the session check and before the project lookup. The returned `projectId`
 * is the internal integer id used for R2 keys and raw SQL; `projectPublicId`
 * is the id for typed queries and the wire.
 */
export async function resolveKnowledgeProject(
  event: RequestEvent,
  options: KnowledgeAccessOptions = {},
): Promise<KnowledgeProjectAccess> {
  const session = await useUserSession()

  if (!session) {
    throw useUnauthorizedError()
  }

  const actorId = parseInt(session.user.id)

  if (options.isMutation) {
    await enforceKnowledgeWriteRateLimit(actorId, event)
  }

  const projectPublicId = readRouteParam(event, 'id')

  if (decodeKnowledgeEntityId(projectPublicId) === null) {
    throw createProjectNotFoundError()
  }

  const project = await requireOpenProject(
    useDb(),
    actorId,
    projectPublicId,
    options.role ?? (options.isMutation ? 'edit' : 'use'),
  )
  const scope = toKnowledgeScope(project, actorId)

  if (!scope) {
    throw createProjectNotFoundError()
  }

  return { ...scope, projectPublicId, role: project.role }
}

/**
 * A project whose files belong to its organization, for a person who can edit
 * it. Any other project keeps its originals in the library of the owner.
 */
export async function resolveGivenKnowledgeProject(
  event: RequestEvent,
): Promise<KnowledgeProjectAccess & { organizationId: number }> {
  const access = await resolveKnowledgeProject(event, { role: 'edit' })
  const { organizationId } = access

  if (!access.isGiven || organizationId === null) {
    throw createError({
      message: 'The files of this project belong to one person',
      status: 409,
      why: 'Only a shared project keeps its own files',
      fix: 'Upload the file to your library',
    })
  }

  return { ...access, organizationId }
}

/**
 * Resolves the project (see `resolveKnowledgeProject`) and then the item in
 * the `itemId` route parameter, matched on owner and project in the same
 * `WHERE`. An item of another project or account is a 404.
 */
export async function resolveKnowledgeItem(
  event: RequestEvent,
  options: KnowledgeAccessOptions = {},
): Promise<KnowledgeItemAccess> {
  const access = await resolveKnowledgeProject(event, options)
  const itemPublicId = readRouteParam(event, 'itemId')
  const itemId = decodeKnowledgeEntityId(itemPublicId)

  if (itemId === null) {
    throw createItemNotFoundError()
  }

  const item = await useDb()
    .select()
    .from(schema.projectKnowledgeItems)
    .where(and(
      eq(schema.projectKnowledgeItems.id, itemPublicId),
      eq(schema.projectKnowledgeItems.userId, access.userId),
      eq(schema.projectKnowledgeItems.projectId, access.projectId),
    ))
    .get()

  if (!item) {
    throw createItemNotFoundError()
  }

  return { ...access, itemId, item }
}
