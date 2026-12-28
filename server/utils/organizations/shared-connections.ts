import type { ConnectorRecord } from '~~/server/utils/connectors/store'
import type { LoggerLike } from '~~/server/utils/files/logger'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import { and, eq, exists, isNotNull, not, or, sql } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { connectorErrorCodeOf } from '~~/server/utils/connectors/errors'
import {
  createConnector,
  listConnectors,
  updateConnector,
} from '~~/server/utils/connectors/store'
import { encodePublicId } from '~~/server/utils/custom-db-types'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import {
  endOrganizationConnections,
  toOrganizationTarget,
} from '~~/server/utils/organizations/connections'
import {
  isHostBlocked,
} from '~~/server/utils/organizations/connector-store'

/**
 * The connections of a person to the connectors that use one account for
 * everybody (BES-822). A member does nothing for them: the row in
 * `connectors` appears when they first open a place that lists connectors, so
 * they have their own switch, mode and tool settings, like for a sign-in of
 * their own. It holds no key.
 */

type DbClient = ReturnType<typeof useDb>

interface Person {
  organizationId: number
  userId: number
}

/**
 * The connections that a space can work with, with the shared ones of its
 * organization in place. Every list that a member sees or a message uses
 * comes from here.
 */
export async function listSpaceConnectors(
  db: DbClient,
  person: { organizationId: SpaceId, userId: number },
  logger: LoggerLike,
): Promise<ConnectorRecord[]> {
  const { organizationId, userId } = person

  if (organizationId !== null) {
    await updateSharedConnections(db, { organizationId, userId }, logger)
  }

  return await listConnectors(db, userId, organizationId)
}

/** What is missing or older than the account. Most times nothing. */
async function findOutdatedConnections(db: DbClient, person: Person) {
  const { organizationId, userId } = person
  const {
    connectors,
    organizationConnectorAccounts: accounts,
    organizationConnectorPeople: people,
    organizationConnectors: listed,
    organizationMembers: members,
  } = schema

  return await db
    .select({
      listed,
      consentVersion: accounts.consentVersion,
      consentedAt: accounts.consentedAt,
      connectionId: connectors.id,
      authType: connectors.authType,
    })
    .from(accounts)
    .innerJoin(listed, eq(listed.id, accounts.connectorId))
    .innerJoin(members, and(
      eq(members.organizationId, listed.organizationId),
      eq(members.userId, userId),
    ))
    .leftJoin(connectors, and(
      eq(connectors.userId, userId),
      eq(connectors.organizationId, listed.organizationId),
      eq(connectors.organizationConnectorId, listed.id),
    ))
    .where(and(
      eq(listed.organizationId, organizationId),
      eq(listed.enabled, true),
      not(isHostBlocked(organizationId, sql`${listed.host}`)),
      or(
        eq(listed.access, 'everyone'),
        exists(db.select({ id: people.id }).from(people).where(and(
          eq(people.connectorId, listed.id),
          eq(people.userId, userId),
        ))),
      ),
      or(
        sql`${connectors.authType} is not 'shared'`,
        sql`${connectors.consentedAt} is not ${accounts.consentedAt}`,
        sql`${connectors.consentVersion} is not ${accounts.consentVersion}`,
        isNotNull(connectors.consentWithdrawnAt),
        eq(connectors.status, 'needs-auth'),
      ),
    ))
}

/**
 * A new key also takes the old error away. A failure is only logged: the
 * other connectors work, and the next list tries again.
 */
async function updateSharedConnections(
  db: DbClient,
  person: Person,
  logger: LoggerLike,
): Promise<void> {
  try {
    const outdated = await findOutdatedConnections(db, person)

    if (outdated.some(({ connectionId, authType }) => {
      return connectionId !== null && authType !== 'shared'
    })) {
      await endOrganizationConnections(db, {
        ...person,
        isStrandedOnly: true,
      }, logger)
    }

    for (const connection of outdated) {
      const { connectionId, authType, consentVersion, consentedAt } = connection

      if (connectionId !== null && authType === 'shared') {
        await updateConnector(db, person.userId, encodePublicId(connectionId), {
          status: 'ready',
          lastError: null,
          consentVersion,
          consentedAt,
          consentWithdrawnAt: null,
        })

        continue
      }

      await createSharedConnection(db, person, connection, logger)
    }
  } catch (exception) {
    logger.set({
      attributes: {
        organizationConnections: { sharedUpdate: exceptionSummary(exception) },
      },
    })
  }
}

/** Two requests at the same time are fine, the second one has nothing to do. */
async function createSharedConnection(
  db: DbClient,
  person: Person,
  { listed, consentVersion, consentedAt }: Awaited<
    ReturnType<typeof findOutdatedConnections>
  >[number],
  logger: LoggerLike,
): Promise<void> {
  try {
    const target = await toOrganizationTarget(listed)

    await createConnector(db, {
      userId: person.userId,
      organization: target.organization,
      title: target.title,
      url: target.url,
      slugBase: target.slugBase,
      createdVia: target.createdVia,
      presetId: target.presetId,
      connected: {
        authType: 'shared',
        consent: {
          issuerHost: null,
          version: consentVersion,
          givenAt: consentedAt,
        },
      },
    })
  } catch (exception) {
    const code = connectorErrorCodeOf(exception, 'CONNECTOR_UNREACHABLE')

    if (code === 'CONNECTOR_ORGANIZATION_SIGNED_IN') {
      return
    }

    logger.set({
      attributes: {
        organizationConnections: {
          sharedCreate: { connectorId: listed.id, code },
          ...exceptionSummary(exception),
        },
      },
    })
  }
}
