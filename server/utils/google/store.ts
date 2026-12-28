import { and, eq } from 'drizzle-orm'
import {
  getGrantedCapabilities,
  getPartialCalendarAccess,
  isWorkspaceAccountEmail,
} from '#shared/utils/google-connections'
import type {
  GoogleConnectionStatus,
  GoogleConnectionSummary,
} from '#shared/utils/google-connections'
import type { GoogleConnectionMode } from '#shared/utils/organization-google'
import * as schema from '~~/server/db/schema'

type DbClient = ReturnType<typeof useDb>

/**
 * A connection without its token columns. Everything outside
 * `server/utils/google/tokens.ts` reads connections through this shape.
 */
export interface GoogleConnectionRecord {
  id: string
  userId: number
  clientMode: GoogleConnectionMode
  googleSubject: string | null
  googleEmail: string | null
  grantedScopes: string[]
  status: GoogleConnectionStatus
  /** The client of the organization it was made with, else null. */
  organizationClientRevision: string | null
  createdAt: Date
  updatedAt: Date
}

export const googleConnectionRecordColumns = {
  id: schema.googleConnections.id,
  userId: schema.googleConnections.userId,
  clientMode: schema.googleConnections.clientMode,
  googleSubject: schema.googleConnections.googleSubject,
  googleEmail: schema.googleConnections.googleEmail,
  grantedScopes: schema.googleConnections.grantedScopes,
  status: schema.googleConnections.status,
  organizationClientRevision:
    schema.googleConnections.organizationClientRevision,
  createdAt: schema.googleConnections.createdAt,
  updatedAt: schema.googleConnections.updatedAt,
}

export async function readGoogleConnection(
  db: DbClient,
  userId: number,
  clientMode: GoogleConnectionMode,
): Promise<GoogleConnectionRecord | null> {
  const [row] = await db
    .select(googleConnectionRecordColumns)
    .from(schema.googleConnections)
    .where(and(
      eq(schema.googleConnections.userId, userId),
      eq(schema.googleConnections.clientMode, clientMode),
    ))
    .limit(1)

  return row ?? null
}

export function toGoogleConnectionSummary(
  record: GoogleConnectionRecord,
): GoogleConnectionSummary {
  const partialCalendar = record.status === 'active'
    ? getPartialCalendarAccess(record.grantedScopes)
    : null

  return {
    clientMode: record.clientMode,
    status: record.status,
    email: record.googleEmail,
    isWorkspaceAccount: isWorkspaceAccountEmail(record.googleEmail),
    capabilities: record.status === 'active'
      ? getGrantedCapabilities(record.grantedScopes)
      : [],
    ...(partialCalendar ? { partialCalendar } : {}),
    connectedAt: record.createdAt.toISOString(),
  }
}

/**
 * Deletes a connection row only while it is still `revoked`: a reconnect
 * upserts the same row back to `active`, and that row must survive.
 */
export async function deleteRevokedGoogleConnection(
  db: DbClient,
  connectionId: string,
): Promise<boolean> {
  const deleted = await db
    .delete(schema.googleConnections)
    .where(and(
      eq(schema.googleConnections.id, connectionId),
      eq(schema.googleConnections.status, 'revoked'),
    ))
    .returning({ id: schema.googleConnections.id })

  return deleted.length > 0
}
