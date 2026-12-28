import type { SQL } from 'drizzle-orm'
import type { GoogleService } from '#shared/utils/google-tool-catalog'
import type {
  OrganizationGoogleSettings,
  OrganizationGoogleToolRules,
} from '#shared/utils/organization-google'
import type { OrganizationToolRule } from '#shared/utils/organization-connectors'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { OrganizationPolicyChange } from '~~/server/utils/organizations/policy-store'
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import {
  ORGANIZATION_GOOGLE_SERVICE_TITLES,
  ORGANIZATION_GOOGLE_SUBJECT,
  readOrganizationGoogleToolRules,
} from '#shared/utils/organization-google'
import * as schema from '~~/server/db/schema'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import {
  getToolsAction,
  recordConnectorEvent,
} from '~~/server/utils/organizations/connector-store'

/**
 * The Google OAuth client of an organization (BES-828). This file is the only
 * reader of the secret, and nothing here gives it to a route: it goes only to
 * Google's token address. See "Google" in `docs/organizations.md`.
 */

type DbClient = ReturnType<typeof useDb>

const { organizationGoogleClients, organizations } = schema

const SERVICE_COLUMNS = {
  drive: 'isDriveOn',
  gmail: 'isGmailOn',
  calendar: 'isCalendarOn',
} as const satisfies Record<GoogleService, string>

/** Everything but the secret. */
export interface OrganizationGoogleClient extends OrganizationGoogleSettings {
  organizationId: number
  clientId: string
  revision: string
  isRejected: boolean
}

export interface OrganizationGoogleCredentials {
  clientId: string
  clientSecret: string
}

function hasClient(organizationId: number): SQL {
  return sql`exists (
    select 1 from organization_google_clients g
    where g.organization_id = ${organizationId}
  )`
}

export async function readOrganizationGoogleClient(
  db: Pick<DbClient, 'select'>,
  organizationId: number,
): Promise<OrganizationGoogleClient | null> {
  const [row] = await db
    .select({
      clientId: organizationGoogleClients.clientId,
      revision: organizationGoogleClients.revision,
      isDriveOn: organizationGoogleClients.isDriveOn,
      isGmailOn: organizationGoogleClients.isGmailOn,
      isCalendarOn: organizationGoogleClients.isCalendarOn,
      toolRules: organizationGoogleClients.toolRules,
      rejectedAt: organizationGoogleClients.rejectedAt,
    })
    .from(organizationGoogleClients)
    .where(eq(organizationGoogleClients.organizationId, organizationId))
    .limit(1)

  return row
    ? {
      organizationId,
      clientId: row.clientId,
      revision: row.revision,
      services: {
        drive: row.isDriveOn,
        gmail: row.isGmailOn,
        calendar: row.isCalendarOn,
      },
      toolRules: readOrganizationGoogleToolRules(row.toolRules),
      isRejected: row.rejectedAt !== null,
    }
    : null
}

/**
 * The pair for one request to Google, or null when this client was replaced or
 * deleted. Never store or return the result.
 */
export async function readOrganizationGoogleCredentials(
  db: Pick<DbClient, 'select'>,
  { organizationId, revision }: { organizationId: number, revision: string },
): Promise<OrganizationGoogleCredentials | null> {
  const [row] = await db
    .select({
      clientId: organizationGoogleClients.clientId,
      clientSecretEncrypted: organizationGoogleClients.clientSecretEncrypted,
    })
    .from(organizationGoogleClients)
    .where(and(
      eq(organizationGoogleClients.organizationId, organizationId),
      eq(organizationGoogleClients.revision, revision),
    ))
    .limit(1)

  return row
    ? {
      clientId: row.clientId,
      clientSecret: await useDecryptText(row.clientSecretEncrypted),
    }
    : null
}

/**
 * Saves the client or puts a new one in its place. A new client starts with
 * every service off, so nobody is asked for anything before an owner or admin
 * chose it. A replaced one keeps the services and the rules.
 */
export async function saveOrganizationGoogleClient(
  db: DbClient,
  change: OrganizationPolicyChange,
  credentials: OrganizationGoogleCredentials,
): Promise<void> {
  const { organizationId } = change
  const clientSecret = await useEncryptText(credentials.clientSecret)
  const isReplaced = hasClient(organizationId)

  await db.batch([
    recordConnectorEvent(
      db,
      change,
      { action: 'app-saved', subject: ORGANIZATION_GOOGLE_SUBJECT },
      sql`not ${isReplaced}`,
    ),
    recordConnectorEvent(
      db,
      change,
      { action: 'app-replaced', subject: ORGANIZATION_GOOGLE_SUBJECT },
      isReplaced,
    ),
    db.insert(organizationGoogleClients)
      .select(db
        .select({
          id: sql<number>`null`.as('id'),
          createdAt: sql<Date>`unixepoch()`.as('created_at'),
          updatedAt: sql<Date>`unixepoch()`.as('updated_at'),
          organizationId: sql<number>`${organizations.id}`
            .as('organization_id'),
          clientId: sql<string>`${credentials.clientId}`.as('client_id'),
          clientSecretEncrypted: sql<string>`${clientSecret}`
            .as('client_secret_encrypted'),
          revision: sql<string>`${crypto.randomUUID()}`.as('revision'),
          isDriveOn: sql<boolean>`0`.as('is_drive_on'),
          isGmailOn: sql<boolean>`0`.as('is_gmail_on'),
          isCalendarOn: sql<boolean>`0`.as('is_calendar_on'),
          toolRules: sql<OrganizationGoogleToolRules>`'{}'`.as('tool_rules'),
          rejectedAt: sql<Date | null>`null`.as('rejected_at'),
        })
        .from(organizations)
        .where(eq(organizations.id, organizationId)))
      .onConflictDoUpdate({
        target: organizationGoogleClients.organizationId,
        set: {
          updatedAt: sql`excluded.updated_at`,
          clientId: sql`excluded.client_id`,
          clientSecretEncrypted: sql`excluded.client_secret_encrypted`,
          revision: sql`excluded.revision`,
          rejectedAt: null,
        },
      }),
  ])
}

export async function deleteOrganizationGoogleClient(
  db: DbClient,
  change: OrganizationPolicyChange,
): Promise<void> {
  await db.batch([
    recordConnectorEvent(
      db,
      change,
      { action: 'app-deleted', subject: ORGANIZATION_GOOGLE_SUBJECT },
      hasClient(change.organizationId),
    ),
    db.delete(organizationGoogleClients)
      .where(eq(
        organizationGoogleClients.organizationId,
        change.organizationId,
      )),
  ])
}

/** False means that there is no client. */
export async function setOrganizationGoogleService(
  db: DbClient,
  change: OrganizationPolicyChange,
  service: GoogleService,
  isOn: boolean,
): Promise<boolean> {
  const column = SERVICE_COLUMNS[service]
  const [, saved] = await db.batch([
    recordConnectorEvent(
      db,
      change,
      {
        action: isOn ? 'connector-on' : 'connector-off',
        subject: ORGANIZATION_GOOGLE_SERVICE_TITLES[service],
      },
      sql`exists (
        select 1 from ${organizationGoogleClients}
        where ${organizationGoogleClients.organizationId}
          = ${change.organizationId}
          and ${organizationGoogleClients[column]} = ${isOn ? 0 : 1}
      )`,
    ),
    db.update(organizationGoogleClients)
      .set({ [column]: isOn })
      .where(eq(
        organizationGoogleClients.organizationId,
        change.organizationId,
      ))
      .returning({ id: organizationGoogleClients.id }),
  ])

  return saved.length > 0
}

export interface GoogleToolRuleChange {
  name: string
  rule: OrganizationToolRule
}

/**
 * Changes the rules of these tools and leaves the others as they are, in one
 * statement, so two admins at the same moment do not undo each other. False
 * means that there is no client.
 */
export async function saveOrganizationGoogleToolRules(
  db: DbClient,
  change: OrganizationPolicyChange,
  service: GoogleService,
  rules: readonly GoogleToolRuleChange[],
): Promise<boolean> {
  const patch = JSON.stringify(Object.fromEntries(rules.map((tool) => {
    return [tool.name, tool.rule]
  })))
  const [, saved] = await db.batch([
    recordConnectorEvent(
      db,
      change,
      {
        action: getToolsAction(rules),
        subject: ORGANIZATION_GOOGLE_SERVICE_TITLES[service],
        toolName: rules.length === 1 ? rules[0]!.name : null,
        amount: rules.length,
      },
      hasClient(change.organizationId),
    ),
    db.update(organizationGoogleClients)
      .set({
        toolRules: sql`json_patch(
          ${organizationGoogleClients.toolRules}, ${patch}
        )`,
      })
      .where(eq(
        organizationGoogleClients.organizationId,
        change.organizationId,
      ))
      .returning({ id: organizationGoogleClients.id }),
  ])

  return saved.length > 0
}

/**
 * Remembers whether Google accepts the client, so the owners and admins see a
 * secret that stopped working. Never throws.
 */
export async function settleOrganizationGoogleClient(
  db: DbClient,
  revision: string,
  isAccepted: boolean,
  logger?: LoggerLike,
): Promise<void> {
  const { rejectedAt } = organizationGoogleClients

  try {
    await db
      .update(organizationGoogleClients)
      .set({
        rejectedAt: isAccepted ? null : new Date(),
        updatedAt: sql`${organizationGoogleClients.updatedAt}`,
      })
      .where(and(
        eq(organizationGoogleClients.revision, revision),
        isAccepted ? isNotNull(rejectedAt) : isNull(rejectedAt),
      ))
  } catch (exception) {
    logger?.set({
      attributes: {
        organizationGoogle: { clientState: exceptionSummary(exception) },
      },
    })
  }
}
