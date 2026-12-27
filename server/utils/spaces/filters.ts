import type { AnyColumn, SQL } from 'drizzle-orm'
import { sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'

/**
 * Where a row belongs: the number of an organization, or null for the
 * personal space of its user.
 */
export type SpaceId = number | null

/** A chat, or another row that others take their space from. */
export interface SpaceRow {
  id: string
  organizationId: SpaceId
}

/** Chats, projects, files, artifacts, documents: a row of one person. */
interface SpaceTable {
  organizationId: AnyColumn
  userId: AnyColumn
}

/** A suspended organization is closed for every member (BES-764). */
function isMemberSql(table: SpaceTable): SQL {
  const { organizationMembers, organizations } = schema

  return sql`exists (
    select 1 from ${organizationMembers}
    inner join ${organizations}
      on ${organizations.id} = ${organizationMembers.organizationId}
      and ${organizations.suspendedAt} is null
    where ${organizationMembers.organizationId} = ${table.organizationId}
      and ${organizationMembers.userId} = ${table.userId}
  )`
}

/**
 * The person may open this row by its id: it is personal, or they are still a
 * member of its organization, which is not suspended. Every query that finds a
 * row by an id adds it next to the check of the user (BES-761). It works as
 * `RAW` of a relational query too.
 */
export function isInReachableSpace(table: SpaceTable): SQL {
  return sql`(${table.organizationId} is null or ${isMemberSql(table)})`
}

/**
 * Rows of exactly this space, for lists and for ids that must belong to the
 * same space as the chat. A former member gets nothing.
 */
export function isInSpace(table: SpaceTable, spaceId: SpaceId): SQL {
  return spaceId === null
    ? sql`${table.organizationId} is null`
    : sql`(${table.organizationId} = ${spaceId} and ${isMemberSql(table)})`
}

/** `isInSpace` for a caller that names a space, `isInReachableSpace` else. */
export function isInGivenSpace(
  table: SpaceTable,
  spaceId: SpaceId | undefined,
): SQL {
  return spaceId === undefined
    ? isInReachableSpace(table)
    : isInSpace(table, spaceId)
}
