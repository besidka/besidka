import { sql } from 'drizzle-orm'
import { createError } from 'evlog'
import {
  KNOWLEDGE_STORAGE_PREFIX,
  knowledgeProjectPrefix,
  knowledgeUserPrefix,
} from '~~/server/utils/knowledge/storage-keys'

const listPageLimit = 1000
const requiredPrefixStart = `${KNOWLEDGE_STORAGE_PREFIX}/u`
const guardedPrefixPattern = /^knowledge\/u[1-9]\d*\/(?:p[1-9]\d*\/)?$/

export interface KnowledgePurgeResult {
  objectsDeleted: number
  batches: number
}

export interface KnowledgePurgeBucket {
  list: (options: {
    prefix: string
    cursor?: string
    limit: number
  }) => Promise<{
    objects: Array<{ key: string }>
    truncated: boolean
    cursor?: string
  }>
  delete: (keys: string[]) => Promise<unknown>
}

/**
 * Deletes every R2 object under a knowledge prefix, one listed page at a
 * time. Pages are processed sequentially and each page is removed with a
 * single batch delete, so a purge never holds more than one R2 connection.
 * `keptPrefixes` are skipped. The prefix guard keeps a malformed argument from
 * ever widening the delete beyond `knowledge/u<userId>/...`.
 */
export async function deleteKnowledgePrefix(
  prefix: string,
  storage: KnowledgePurgeBucket = useFileStorage(),
  keptPrefixes: string[] = [],
): Promise<KnowledgePurgeResult> {
  if (!guardedPrefixPattern.test(prefix)) {
    throw createError({
      message: 'Refusing to purge a non-knowledge prefix',
      status: 500,
      why: `Prefix "${prefix}" is outside ${requiredPrefixStart}<userId>/`,
      fix: 'Build the prefix with knowledgeUserPrefix or knowledgeProjectPrefix',
    })
  }

  const result: KnowledgePurgeResult = { objectsDeleted: 0, batches: 0 }
  let cursor: string | undefined

  do {
    const page = await storage.list({
      prefix,
      cursor,
      limit: listPageLimit,
    })
    const keys = page.objects
      .map(object => object.key)
      .filter((key) => {
        return !keptPrefixes.some(keptPrefix => key.startsWith(keptPrefix))
      })

    if (keys.length > 0) {
      await storage.delete(keys)

      result.objectsDeleted += keys.length
      result.batches++
    }

    if (page.truncated && !page.cursor) {
      throw createError({
        message: 'Knowledge purge stopped before listing finished',
        status: 500,
        why: `R2 reported a truncated page under "${prefix}" without a cursor`,
        fix: 'Retry the purge; the remaining objects were not deleted',
      })
    }

    cursor = page.truncated ? page.cursor : undefined
  } while (cursor)

  return result
}

/**
 * Everything of an account that is deleted, except the text of projects that
 * have another owner now: it stays in the folder of this person (BES-823).
 */
export async function purgeProjectKnowledge(
  userId: number,
): Promise<KnowledgePurgeResult> {
  const handedOver = await useDb().all<{ id: number }>(sql`
    select id from projects
    where knowledge_storage_user_id = ${userId} and user_id <> ${userId}
  `)

  return deleteKnowledgePrefix(
    knowledgeUserPrefix(userId),
    useFileStorage(),
    handedOver.map(({ id }) => knowledgeProjectPrefix(userId, id)),
  )
}

export async function purgeProjectKnowledgeForProject(
  userId: number,
  projectId: number,
): Promise<KnowledgePurgeResult> {
  return deleteKnowledgePrefix(knowledgeProjectPrefix(userId, projectId))
}
