import {
  index, integer, snakeCase, text, uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import {
  CONNECTOR_REQUEST_STATUSES,
  ORGANIZATION_CONNECTOR_ACCESS,
  ORGANIZATION_CONNECTOR_ACTIONS,
  ORGANIZATION_TOOL_RULES,
} from '#shared/utils/organization-connectors'
import {
  defaultSchema,
  defaultSchemaCreatedAtOnly,
  defaultSchemaIdOnly,
} from '../../utils/schema'

/**
 * The connectors on the list of an organization (BES-817). A row is a rule
 * for one address, not a connection: the sign-in of a member is a row of
 * `connectors` that names this one (BES-820).
 * `addressHash` finds the address without decrypting it, see
 * `server/utils/organizations/connector-address.ts`. `unreviewedSeenAt` is
 * set when a message met a tool that nobody reviewed. No foreign key and no
 * cascade, like the other tables of an organization: the deletion of the
 * organization deletes the rows of all its tables.
 */
export const organizationConnectors = snakeCase.table(
  'organization_connectors',
  {
    ...defaultSchema,
    organizationId: integer({ mode: 'number' }).notNull(),
    title: text().notNull(),
    host: text().notNull(),
    urlEncrypted: text().notNull(),
    addressHash: text().notNull(),
    presetId: text(),
    enabled: integer({ mode: 'boolean' }).notNull(),
    access: text({ enum: ORGANIZATION_CONNECTOR_ACCESS }).notNull(),
    unreviewedSeenAt: integer({ mode: 'timestamp' }),
  },
  table => [
    uniqueIndex('uq_organization_connectors_organization_address')
      .on(table.organizationId, table.addressHash),
  ],
)

/**
 * The one key that everybody uses for a connector (BES-822). A connector with
 * no row here asks each member to sign in. A table of its own, so no reader of
 * the list ever loads the key: only
 * `server/utils/organizations/connector-account.ts` does. The organization
 * owns the key, so it outlives the account of the person who saved it. The
 * consent is the one that person gave for everybody. `rejectedAt` is set when
 * the service stops accepting the key.
 */
export const organizationConnectorAccounts = snakeCase.table(
  'organization_connector_accounts',
  {
    ...defaultSchema,
    organizationId: integer({ mode: 'number' }).notNull(),
    connectorId: integer({ mode: 'number' }).notNull(),
    headerName: text().notNull(),
    headerValueEncrypted: text().notNull(),
    consentVersion: text().notNull(),
    consentedAt: integer({ mode: 'timestamp' }).notNull(),
    rejectedAt: integer({ mode: 'timestamp' }),
  },
  table => [
    uniqueIndex('uq_organization_connector_accounts_connector')
      .on(table.connectorId),
    index('idx_organization_connector_accounts_organization')
      .on(table.organizationId),
  ],
)

/**
 * The app that an organization registered at the service of a connector
 * (BES-827). Members sign in through it, and only through it. A table of its
 * own for the same reason as the key above: only
 * `server/utils/organizations/connector-app.ts` reads the secret.
 * `tokenEndpoint` is the only address that ever gets the secret. `revision`
 * is new with every save, and a sign-in names the one it was made with, so
 * every older sign-in ends. Null `scopes` asks for none. `rejectedAt` is set
 * when the service stops accepting the app.
 */
export const organizationConnectorApps = snakeCase.table(
  'organization_connector_apps',
  {
    ...defaultSchema,
    organizationId: integer({ mode: 'number' }).notNull(),
    connectorId: integer({ mode: 'number' }).notNull(),
    clientId: text().notNull(),
    clientSecretEncrypted: text().notNull(),
    issuer: text().notNull(),
    tokenEndpoint: text().notNull(),
    tokenEndpointAuthMethod: text({
      enum: ['client_secret_post', 'client_secret_basic'],
    }).notNull(),
    scopes: text(),
    revision: text().notNull(),
    rejectedAt: integer({ mode: 'timestamp' }),
  },
  table => [
    uniqueIndex('uq_organization_connector_apps_connector')
      .on(table.connectorId),
    index('idx_organization_connector_apps_organization')
      .on(table.organizationId),
  ],
)

/**
 * The headers that a gateway in front of a connector asks for (BES-829), such
 * as a service token of Cloudflare Access. A table of its own for the same
 * reason as the key above: only
 * `server/utils/organizations/connector-gateway.ts` reads the values.
 * `origin` is the only place that gets them. The row outlives its connector
 * until the sign-ins of the members are revoked, because the gateway stands in
 * front of that request too.
 */
export const organizationConnectorGateways = snakeCase.table(
  'organization_connector_gateways',
  {
    ...defaultSchema,
    organizationId: integer({ mode: 'number' }).notNull(),
    connectorId: integer({ mode: 'number' }).notNull(),
    origin: text().notNull(),
    headerNames: text({ mode: 'json' }).$type<string[]>().notNull(),
    headersEncrypted: text().notNull(),
  },
  table => [
    uniqueIndex('uq_organization_connector_gateways_connector')
      .on(table.connectorId),
    index('idx_organization_connector_gateways_organization')
      .on(table.organizationId),
  ],
)

/**
 * Who had turned a connector off when their connection to it ended, because an
 * owner or admin deleted the key or changed how people sign in (BES-822). The
 * next shared connection of that person starts turned off.
 */
export const organizationConnectorOptOuts = snakeCase.table(
  'organization_connector_opt_outs',
  {
    ...defaultSchemaIdOnly,
    ...defaultSchemaCreatedAtOnly,
    organizationId: integer({ mode: 'number' }).notNull(),
    connectorId: integer({ mode: 'number' }).notNull(),
    userId: integer({ mode: 'number' }).notNull(),
  },
  table => [
    uniqueIndex('uq_organization_connector_opt_outs_connector_user')
      .on(table.connectorId, table.userId),
    index('idx_organization_connector_opt_outs_organization_user')
      .on(table.organizationId, table.userId),
    index('idx_organization_connector_opt_outs_user').on(table.userId),
  ],
)

/** Who can use a connector whose `access` is `chosen`. */
export const organizationConnectorPeople = snakeCase.table(
  'organization_connector_people',
  {
    ...defaultSchemaIdOnly,
    ...defaultSchemaCreatedAtOnly,
    organizationId: integer({ mode: 'number' }).notNull(),
    connectorId: integer({ mode: 'number' }).notNull(),
    userId: integer({ mode: 'number' }).notNull(),
  },
  table => [
    uniqueIndex('uq_organization_connector_people_connector_user')
      .on(table.connectorId, table.userId),
    index('idx_organization_connector_people_organization_user')
      .on(table.organizationId, table.userId),
    index('idx_organization_connector_people_user').on(table.userId),
  ],
)

/**
 * The rule of each reviewed tool. It counts only while the tool has the
 * definition that was reviewed. A tool without a row is off.
 */
export const organizationConnectorTools = snakeCase.table(
  'organization_connector_tools',
  {
    ...defaultSchema,
    organizationId: integer({ mode: 'number' }).notNull(),
    connectorId: integer({ mode: 'number' }).notNull(),
    toolName: text().notNull(),
    definitionHash: text().notNull(),
    rule: text({ enum: ORGANIZATION_TOOL_RULES }).notNull(),
  },
  table => [
    uniqueIndex('uq_organization_connector_tools_connector_name')
      .on(table.connectorId, table.toolName),
    index('idx_organization_connector_tools_organization')
      .on(table.organizationId),
  ],
)

/** A blocked host blocks its subdomains too, and wins over the list. */
export const organizationBlockedHosts = snakeCase.table(
  'organization_blocked_hosts',
  {
    ...defaultSchemaIdOnly,
    ...defaultSchemaCreatedAtOnly,
    organizationId: integer({ mode: 'number' }).notNull(),
    host: text().notNull(),
  },
  table => [
    uniqueIndex('uq_organization_blocked_hosts_organization_host')
      .on(table.organizationId, table.host),
  ],
)

/**
 * The record of every change of the connectors of an organization. `subject`
 * is the title of the connector or the blocked host, so it stays readable
 * after the row is gone. `actorUserId` and `memberUserId` become null when
 * that person deletes their account.
 */
export const organizationConnectorEvents = snakeCase.table(
  'organization_connector_events',
  {
    ...defaultSchemaIdOnly,
    ...defaultSchemaCreatedAtOnly,
    organizationId: integer({ mode: 'number' }).notNull(),
    actorUserId: integer({ mode: 'number' }),
    action: text({ enum: ORGANIZATION_CONNECTOR_ACTIONS }).notNull(),
    subject: text(),
    toolName: text(),
    amount: integer({ mode: 'number' }),
    memberUserId: integer({ mode: 'number' }),
  },
  table => [
    index('idx_organization_connector_events_organization')
      .on(table.organizationId, table.id),
    index('idx_organization_connector_events_actor').on(table.actorUserId),
    index('idx_organization_connector_events_member').on(table.memberUserId),
  ],
)

/**
 * What members ask to have on the list (BES-821), one row for a person and an
 * address. The address is encrypted and found by its hash, as on the list.
 * Taking a request back deletes the row, a new request for the same address
 * opens an answered one again, and the sweep deletes a request 90 days after
 * its answer. `answerNote` is what the owner or admin wrote with a refusal.
 * `isFromDirectory` is off or null for an address that the member typed.
 */
export const organizationConnectorRequests = snakeCase.table(
  'organization_connector_requests',
  {
    ...defaultSchema,
    organizationId: integer({ mode: 'number' }).notNull(),
    userId: integer({ mode: 'number' }).notNull(),
    title: text().notNull(),
    host: text().notNull(),
    urlEncrypted: text().notNull(),
    addressHash: text().notNull(),
    presetId: text(),
    isFromDirectory: integer({ mode: 'boolean' }),
    reason: text().notNull(),
    status: text({ enum: CONNECTOR_REQUEST_STATUSES }).notNull(),
    answerNote: text(),
    answeredAt: integer({ mode: 'timestamp' }),
  },
  table => [
    uniqueIndex('uq_organization_connector_requests_person_address')
      .on(table.organizationId, table.userId, table.addressHash),
    index('idx_organization_connector_requests_status')
      .on(table.organizationId, table.status),
    index('idx_organization_connector_requests_user').on(table.userId),
    index('idx_organization_connector_requests_answered')
      .on(table.answeredAt),
  ],
)
