import type { SQL } from 'drizzle-orm'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { and, asc, count, eq, isNotNull, ne, sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import { disconnectGoogleConnection } from '~~/server/utils/google/connection'
import { GOOGLE_PURGE_REVOKE_DEADLINE_MS } from '~~/server/utils/google/tokens'

/**
 * The Google connections that members made for one organization (BES-828).
 * See "Google" in `docs/organizations.md`.
 */

type DbClient = ReturnType<typeof useDb>

const END_LIMIT = 100
const { googleConnections } = schema

export interface EndedGoogleConnectionsScope {
  organizationId?: number
  userId?: number
  /** Only those that nobody may use any more. */
  isStrandedOnly?: boolean
}

/** The person left, or the client is gone or is another one now. */
function isStranded(): SQL {
  return sql`(not exists (
    select 1 from organization_members m
    where m.organization_id = ${googleConnections.organizationId}
      and m.user_id = ${googleConnections.userId}
  ) or not exists (
    select 1 from organization_google_clients g
    where g.organization_id = ${googleConnections.organizationId}
      and g.revision = ${googleConnections.organizationClientRevision}
  ))`
}

/**
 * Ends connections for good: revokes the grants at Google and deletes the
 * rows. The calls stopped before this, because the gate reads the membership
 * and the client for every token.
 *
 * Each connection ends only while it still belongs to the client it was picked
 * with, so a member who connects again meanwhile keeps the new connection.
 *
 * It never throws and spends about 10 seconds at most. What is left after
 * that, the hourly `organization-data-sweep` ends.
 */
export async function endOrganizationGoogleConnections(
  db: DbClient,
  scope: EndedGoogleConnectionsScope,
  logger: LoggerLike,
): Promise<void> {
  const deadline = Date.now() + GOOGLE_PURGE_REVOKE_DEADLINE_MS
  const errors: unknown[] = []
  let ended = 0
  let revoked = 0
  let left = 0

  try {
    const rows = await db
      .select({
        userId: googleConnections.userId,
        clientMode: googleConnections.clientMode,
        organizationClientRevision:
          googleConnections.organizationClientRevision,
      })
      .from(googleConnections)
      .where(and(
        scope.organizationId === undefined
          ? isNotNull(googleConnections.organizationId)
          : eq(googleConnections.organizationId, scope.organizationId),
        scope.userId === undefined
          ? undefined
          : eq(googleConnections.userId, scope.userId),
        scope.isStrandedOnly ? isStranded() : undefined,
      ))
      .orderBy(asc(googleConnections.updatedAt))
      .limit(END_LIMIT)

    for (const [index, row] of rows.entries()) {
      const remainingMs = deadline - Date.now()

      if (remainingMs <= 0) {
        left = rows.length - index

        break
      }

      try {
        const result = await disconnectGoogleConnection({
          db,
          ...row,
          logger,
          fetchOptions: { timeoutMs: remainingMs },
        })

        ended += result.disconnected ? 1 : 0
        revoked += result.revoked ? 1 : 0
      } catch (exception) {
        errors.push(exceptionSummary(exception))
      }
    }
  } catch (exception) {
    errors.push(exceptionSummary(exception))
  }

  if (ended === 0 && left === 0 && errors.length === 0) {
    return
  }

  logger.set({
    attributes: {
      organizationGoogleConnections: {
        ended,
        revoked,
        left,
        ...(errors.length > 0 ? { errors } : {}),
      },
    },
  })
}

/** How many members are connected with this client. Never who. */
export async function countOrganizationGoogleConnections(
  db: DbClient,
  { organizationId, revision }: { organizationId: number, revision: string },
): Promise<number> {
  const [row] = await db
    .select({ connected: count() })
    .from(googleConnections)
    .where(and(
      eq(googleConnections.organizationId, organizationId),
      eq(googleConnections.organizationClientRevision, revision),
      ne(googleConnections.status, 'revoked'),
    ))

  return row?.connected ?? 0
}
