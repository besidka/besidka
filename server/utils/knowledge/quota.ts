import { and, eq, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

/** An item of a project follows the space of the project. */
export function isKnowledgeItemInReachableSpace(): SQL {
  return sql`exists (
    select 1 from ${schema.projects}
    where ${schema.projects.id} = ${schema.projectKnowledgeItems.projectId}
      and ${isInReachableSpace(schema.projects)}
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
