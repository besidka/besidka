import { and, eq, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

/**
 * An item of a project follows the space of the project. The items of a
 * project whose files belong to the organization count toward the storage of
 * the organization instead, see `server/utils/organizations/storage.ts`.
 */
export function isKnowledgeItemInReachableSpace(): SQL {
  return sql`exists (
    select 1 from ${schema.projects}
    where ${schema.projects.id} = ${schema.projectKnowledgeItems.projectId}
      and ${schema.projects.filesGivenAt} is null
      and ${isInReachableSpace(schema.projects)}
  )`
}

/** The files of the project of this item were not given to an organization. */
export function isPersonalKnowledgeItemSql(projectId: SQL): SQL {
  return sql`not exists (
    select 1 from projects as given_project
    where given_project.id = ${projectId}
      and given_project.files_given_at is not null
  )`
}

export function userKnowledgeTextBytesSql(userId: number): SQL<number> {
  return sql<number>`(
    select coalesce(sum(${schema.projectKnowledgeItems.textBytes}), 0)
    from ${schema.projectKnowledgeItems}
    where ${and(
      eq(schema.projectKnowledgeItems.userId, userId),
      isKnowledgeItemInReachableSpace(),
    )}
  )`
}

export async function getUserKnowledgeTextBytes(
  userId: number,
): Promise<number> {
  const db = useDb()
  const result = await db
    .select({
      used: sql<number>`coalesce(
        sum(${schema.projectKnowledgeItems.textBytes}), 0
      )`.mapWith(Number),
    })
    .from(schema.projectKnowledgeItems)
    .where(and(
      eq(schema.projectKnowledgeItems.userId, userId),
      isKnowledgeItemInReachableSpace(),
    ))
    .get()

  return result?.used ?? 0
}
