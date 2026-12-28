import type { OrganizationConnectorNotice } from '#shared/types/organization-connectors.d'
import type {
  OrganizationConnectorRefusal,
  OrganizationConnectorRule,
  OrganizationToolRule,
} from '#shared/utils/organization-connectors'
import type { ConnectorAddressEntry } from '~~/server/utils/connectors/store'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm'
import {
  DEFAULT_ORGANIZATION_CONNECTOR_RULE,
  isHostUnder,
} from '#shared/utils/organization-connectors'
import * as schema from '~~/server/db/schema'
import {
  listConnectorUrls,
  readConnectorAddress,
} from '~~/server/utils/connectors/store'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import {
  hashConnectorAddress,
  readAddressHost,
} from '~~/server/utils/organizations/connector-address'
import {
  isFeatureGroupOff,
  toOrganizationPolicy,
} from '~~/server/utils/organizations/policy'

/**
 * Whether a connection of a member, and each of its tools, may be used in the
 * space of an organization (BES-817). A listed connector works only through
 * the sign-in that the member made for this organization (BES-820), or with
 * the one key of the organization (BES-822).
 * `createConnectorGate` is the only way in: the send plans with it and asks
 * it again before every call, so a change counts for the next call of a
 * message that already runs. See "Connectors" in `docs/organizations.md`.
 */

type DbClient = ReturnType<typeof useDb>

const {
  organizationBlockedHosts,
  organizationConnectorAccounts,
  organizationConnectorApps,
  organizationConnectorPeople,
  organizationConnectorTools,
  organizationConnectors,
  organizationMembers,
  organizations,
} = schema

interface ListedConnector {
  id: number
  title: string
  host: string
  addressHash: string
  presetId: string | null
  enabled: boolean
  isForPerson: boolean
  /** Everybody uses the one key of the organization (BES-822). */
  isShared: boolean
  /** The app that members sign in through (BES-827). Null without one. */
  appRevision: string | null
}

interface ReviewedTool {
  definitionHash: string
  rule: OrganizationToolRule
}

export interface OrganizationConnectorRules {
  organizationName: string
  /** Suspended, gone, connectors off, or the person is not a member. */
  isClosed: boolean
  /** The person is an owner or admin. */
  isManager: boolean
  rule: OrganizationConnectorRule
  blockedHosts: readonly string[]
  listed: readonly ListedConnector[]
  /** By the id of the listed connector, then by the name of the tool. */
  tools: ReadonlyMap<number, ReadonlyMap<string, ReviewedTool>>
}

export interface ConnectorAddress {
  host: string
  addressHash: string
  /** The listed connector that the sign-in is for. Null when personal. */
  organizationConnectorId: number | null
  /** The connection has no sign-in, it uses the key of the organization. */
  isShared: boolean
  /** The app of the organization that the sign-in was made with. */
  appRevision: string | null
}

/**
 * One batch, so all the rules are from the same moment. Only the tools of
 * `addressHashes` are read. A D1 batch returns rows by the name of the
 * column, so two columns of one query never share a name here.
 */
export async function loadOrganizationConnectorRules(
  db: DbClient,
  input: {
    organizationId: number
    userId: number
    addressHashes: readonly string[]
  },
): Promise<OrganizationConnectorRules> {
  const { organizationId, userId } = input
  const [
    organizationRows,
    blockedRows,
    connectorRows,
    toolRows,
  ] = await db.batch([
    db
      .select({
        name: organizations.name,
        featureRules: organizations.featureRules,
        allowedModels: organizations.allowedModels,
        providerRules: organizations.providerRules,
        highestModelPrice: organizations.highestModelPrice,
        allowsMemberKeys: organizations.allowsMemberKeys,
        siteFeatureRules: organizations.siteFeatureRules,
        suspendedAt: organizations.suspendedAt,
        connectorRule: organizations.connectorRule,
        memberId: sql<number | null>`${organizationMembers.id}`
          .as('member_id'),
        memberRole: sql<string | null>`${organizationMembers.role}`
          .as('member_role'),
      })
      .from(organizations)
      .leftJoin(organizationMembers, and(
        eq(organizationMembers.organizationId, organizations.id),
        eq(organizationMembers.userId, userId),
      ))
      .where(eq(organizations.id, organizationId))
      .limit(1),
    db
      .select({ host: organizationBlockedHosts.host })
      .from(organizationBlockedHosts)
      .where(eq(organizationBlockedHosts.organizationId, organizationId)),
    db
      .select({
        id: organizationConnectors.id,
        title: organizationConnectors.title,
        host: organizationConnectors.host,
        addressHash: organizationConnectors.addressHash,
        presetId: organizationConnectors.presetId,
        enabled: organizationConnectors.enabled,
        access: organizationConnectors.access,
        personId: sql<number | null>`${organizationConnectorPeople.id}`
          .as('person_id'),
        accountId: sql<number | null>`${organizationConnectorAccounts.id}`
          .as('account_id'),
        appRevision: sql<string | null>`${organizationConnectorApps.revision}`
          .as('app_revision'),
      })
      .from(organizationConnectors)
      .leftJoin(organizationConnectorAccounts, eq(
        organizationConnectorAccounts.connectorId,
        organizationConnectors.id,
      ))
      .leftJoin(organizationConnectorApps, eq(
        organizationConnectorApps.connectorId,
        organizationConnectors.id,
      ))
      .leftJoin(organizationConnectorPeople, and(
        eq(
          organizationConnectorPeople.connectorId,
          organizationConnectors.id,
        ),
        eq(organizationConnectorPeople.userId, userId),
      ))
      .where(eq(organizationConnectors.organizationId, organizationId))
      .orderBy(asc(organizationConnectors.title)),
    db
      .select({
        connectorId: organizationConnectorTools.connectorId,
        toolName: organizationConnectorTools.toolName,
        definitionHash: organizationConnectorTools.definitionHash,
        rule: organizationConnectorTools.rule,
      })
      .from(organizationConnectorTools)
      .innerJoin(
        organizationConnectors,
        eq(organizationConnectors.id, organizationConnectorTools.connectorId),
      )
      .where(and(
        eq(organizationConnectors.organizationId, organizationId),
        inArray(
          organizationConnectors.addressHash,
          [...new Set(input.addressHashes)],
        ),
      )),
  ])
  const organization = organizationRows[0]
  const tools = new Map<number, Map<string, ReviewedTool>>()

  for (const { connectorId, toolName, definitionHash, rule } of toolRows) {
    const ofConnector = tools.get(connectorId) ?? new Map()

    ofConnector.set(toolName, { definitionHash, rule })
    tools.set(connectorId, ofConnector)
  }

  const policy = organization ? toOrganizationPolicy(organization) : null

  return {
    organizationName: organization?.name ?? 'This organization',
    isClosed: !organization?.memberId
      || policy === null
      || policy.isSuspended
      || isFeatureGroupOff(policy, 'connectors'),
    isManager: organization?.memberRole === 'owner'
      || organization?.memberRole === 'admin',
    rule: organization?.connectorRule ?? DEFAULT_ORGANIZATION_CONNECTOR_RULE,
    blockedHosts: blockedRows.map(({ host }) => host),
    listed: connectorRows.map((row) => {
      return {
        id: row.id,
        title: row.title,
        host: row.host,
        addressHash: row.addressHash,
        presetId: row.presetId,
        enabled: row.enabled,
        isForPerson: row.access === 'everyone'
          || (row.access === 'chosen' && row.personId !== null),
        isShared: row.accountId !== null,
        appRevision: row.appRevision,
      }
    }),
    tools,
  }
}

export type ConnectorVerdict
  = | { refusal: OrganizationConnectorRefusal }
    /** `listed` is null for one that no rule names, in an open space. */
    | { refusal: null, listed: ListedConnector | null }

/**
 * A blocked host wins over the list. The rules of a listed connector count
 * in an open space too, and there no other address of its host works, or a
 * small change of the address would be a way around them. A sign-in for the
 * organization belongs to one listed connector and never falls back to the
 * rules of an address that nobody listed. A sign-in of one's own does not
 * work once everybody uses one key, and a shared connection does not work
 * without that key. A sign-in made with another app than the organization has
 * now, or with none, does not work either.
 */
export function judgeConnector(
  rules: OrganizationConnectorRules,
  address: ConnectorAddress,
): ConnectorVerdict {
  if (rules.isClosed) {
    return { refusal: 'closed' }
  }

  if (rules.blockedHosts.some(host => isHostUnder(address.host, host))) {
    return { refusal: 'blocked' }
  }

  const listed = rules.listed.find((connector) => {
    return connector.addressHash === address.addressHash
  })

  if (address.organizationConnectorId !== null) {
    if (listed?.id !== address.organizationConnectorId) {
      return { refusal: 'not-listed' }
    }

    return listed.isShared === address.isShared
      && (listed.isShared || listed.appRevision === address.appRevision)
      ? judgeListedConnector(listed)
      : refuseOwnConnection(listed)
  }

  if (!listed) {
    if (rules.listed.some(({ host }) => host === address.host)) {
      return { refusal: 'other-address' }
    }

    return rules.rule === 'open'
      ? { refusal: null, listed: null }
      : { refusal: 'not-listed' }
  }

  const verdict = judgeListedConnector(listed)

  return verdict.refusal ? verdict : refuseOwnConnection(listed)
}

function refuseOwnConnection(listed: ListedConnector): ConnectorVerdict {
  return { refusal: listed.isShared ? 'shared-account' : 'own-sign-in' }
}

function judgeListedConnector(listed: ListedConnector): ConnectorVerdict {
  if (!listed.enabled) {
    return { refusal: 'off' }
  }

  return listed.isForPerson
    ? { refusal: null, listed }
    : { refusal: 'person' }
}

export type ToolVerdict = OrganizationToolRule | 'unreviewed'

/** A listed tool that is new, or not as it was reviewed, is off. */
export function judgeTool(
  rules: OrganizationConnectorRules,
  listed: ListedConnector | null,
  tool: { name: string, definitionHash: string },
): ToolVerdict {
  if (!listed) {
    return 'allow'
  }

  const reviewed = rules.tools.get(listed.id)?.get(tool.name)

  return reviewed?.definitionHash === tool.definitionHash
    ? reviewed.rule
    : 'unreviewed'
}

export interface ConnectorCallCheck {
  connectorId: string
  toolName: string
  definitionHash: string
  /** The user saw this call and allowed it. */
  isApproved: boolean
}

export type ConnectorCallVerdict = 'allow' | 'ask' | 'refuse'

export interface ConnectorGate {
  organizationName: string
  /** By the id of the connector. A missing one is allowed. */
  refusals: ReadonlyMap<string, OrganizationConnectorRefusal>
  judgeTool: (
    connectorId: string,
    tool: { name: string, definitionHash: string },
  ) => ToolVerdict
  /** Reads the rules again. `ask` is for a call that nobody approved. */
  checkCall: (call: ConnectorCallCheck) => Promise<ConnectorCallVerdict>
  /** Tells the owners and admins that a tool waits for a review. */
  reportUnreviewed: (connectorId: string) => Promise<void>
  /** The personal connections of the person, by the hash of the address. */
  personalConnections: () => ReadonlyMap<string, string>
  /** For the pages of the member. */
  notice: () => OrganizationConnectorNotice
}

/**
 * The rules of one person in one organization, for their connections. One
 * whose address cannot be read is refused, and so is one that belongs to
 * another space.
 */
export async function createConnectorGate(
  db: DbClient,
  input: {
    organizationId: number
    userId: number
    connectorIds: readonly string[]
    logger: LoggerLike
  },
): Promise<ConnectorGate> {
  const { organizationId, userId, logger } = input
  const addresses = new Map<string, ConnectorAddress>()

  const connections = await listConnectorUrls(db, userId, organizationId)

  for (const connection of connections) {
    addresses.set(connection.id, await toAddress(organizationId, connection))
  }

  const rules = await loadOrganizationConnectorRules(db, {
    organizationId,
    userId,
    addressHashes: [...addresses.values()].map(({ addressHash }) => {
      return addressHash
    }),
  })
  const verdicts = new Map(input.connectorIds.map((connectorId) => {
    const address = addresses.get(connectorId)
    const verdict: ConnectorVerdict = address
      ? judgeConnector(rules, address)
      : { refusal: 'not-listed' }

    return [connectorId, verdict]
  }))
  const refusals = new Map([...verdicts].flatMap(([connectorId, verdict]) => {
    return verdict.refusal ? [[connectorId, verdict.refusal] as const] : []
  }))

  async function checkCall(
    call: ConnectorCallCheck,
  ): Promise<ConnectorCallVerdict> {
    try {
      const connection = await readConnectorAddress(
        db,
        userId,
        call.connectorId,
        organizationId,
      )

      if (!connection) {
        return 'refuse'
      }

      const address = await toAddress(organizationId, connection)
      const currentRules = await loadOrganizationConnectorRules(db, {
        organizationId,
        userId,
        addressHashes: [address.addressHash],
      })
      const verdict = judgeConnector(currentRules, address)

      if (verdict.refusal) {
        return 'refuse'
      }

      const tool = judgeTool(currentRules, verdict.listed, {
        name: call.toolName,
        definitionHash: call.definitionHash,
      })

      if (tool === 'ask') {
        return call.isApproved ? 'allow' : 'ask'
      }

      return tool === 'allow' ? 'allow' : 'refuse'
    } catch (exception) {
      logger.set({
        attributes: {
          connectors: { organizationCheck: exceptionSummary(exception) },
        },
      })

      return 'refuse'
    }
  }

  return {
    organizationName: rules.organizationName,
    refusals,
    judgeTool(connectorId, tool) {
      const verdict = verdicts.get(connectorId)

      return !verdict || verdict.refusal
        ? 'off'
        : judgeTool(rules, verdict.listed, tool)
    },
    checkCall,
    async reportUnreviewed(connectorId) {
      const verdict = verdicts.get(connectorId)

      if (!verdict || verdict.refusal || !verdict.listed) {
        return
      }

      try {
        await db
          .update(organizationConnectors)
          .set({
            unreviewedSeenAt: new Date(),
            updatedAt: sql`${organizationConnectors.updatedAt}`,
          })
          .where(and(
            eq(organizationConnectors.id, verdict.listed.id),
            isNull(organizationConnectors.unreviewedSeenAt),
          ))
      } catch (exception) {
        logger.set({
          attributes: {
            connectors: { unreviewedReport: exceptionSummary(exception) },
          },
        })
      }
    },
    personalConnections() {
      return new Map([...addresses].flatMap(([connectorId, address]) => {
        return address.organizationConnectorId === null
          ? [[address.addressHash, connectorId] as const]
          : []
      }))
    },
    notice() {
      return {
        organizationName: rules.organizationName,
        rule: rules.rule,
        listed: rules.listed.flatMap((connector) => {
          const { refusal } = judgeListedAddress(rules, connector)

          return refusal
            ? []
            : [{
              id: String(connector.id),
              title: connector.title,
              host: connector.host,
              presetId: connector.presetId,
              connectionId: connections.find((connection) => {
                return connection.organizationConnectorId === connector.id
              })?.id ?? null,
              isShared: connector.isShared,
            }]
        }),
        refusals: Object.fromEntries(refusals),
      }
    },
  }
}

/** Whether the person may use this entry of the list, with a sign-in. */
export function judgeListedAddress(
  rules: OrganizationConnectorRules,
  listed: ListedConnector,
): ConnectorVerdict {
  return judgeConnector(rules, {
    host: listed.host,
    addressHash: listed.addressHash,
    organizationConnectorId: listed.id,
    isShared: listed.isShared,
    appRevision: listed.appRevision,
  })
}

/**
 * Whether the person may sign in to this entry of the list. An owner or
 * admin also may while it is off or for other people, because the server
 * lists its tools for a review only after a sign-in. The gate still refuses
 * their calls.
 */
export function canSignInToListed(
  rules: OrganizationConnectorRules,
  listed: ListedConnector,
): boolean {
  const { refusal } = judgeListedAddress(rules, listed)

  return refusal === null
    || (rules.isManager && (refusal === 'off' || refusal === 'person'))
}

async function toAddress(
  organizationId: number,
  connection: ConnectorAddressEntry,
): Promise<ConnectorAddress> {
  return {
    host: readAddressHost(connection.url),
    addressHash: await hashConnectorAddress(organizationId, connection.url),
    organizationConnectorId: connection.organizationConnectorId,
    isShared: connection.isShared,
    appRevision: connection.appRevision,
  }
}

/** Which of these connectors a chat cannot use, by the rules of its space. */
export async function listRefusedConnectorIds(
  db: DbClient,
  input: {
    organizationId: number | null
    userId: number
    connectorIds: readonly string[]
    logger: LoggerLike
  },
): Promise<ReadonlySet<string>> {
  const { organizationId } = input

  if (organizationId === null) {
    return new Set()
  }

  const { refusals } = await createConnectorGate(db, {
    ...input,
    organizationId,
  })

  return new Set(refusals.keys())
}
