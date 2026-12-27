import type { OrganizationConnectorToolsPayload } from '#shared/types/organization-connectors.d'
import { defineEventHandler } from 'nuxt/server'
import { assertConnectorWriteRequest } from '~~/server/utils/connectors/route'
import { requireFeature } from '~~/server/utils/features/guards'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  openOrganizationConnector,
} from '~~/server/utils/organizations/connector-request'
import {
  clearUnreviewedTools,
  listOrganizationConnectorTools,
} from '~~/server/utils/organizations/connector-store'
import {
  loadOrganizationToolDefinitions,
  toOrganizationToolItems,
} from '~~/server/utils/organizations/connector-tools'

/**
 * The tools of a listed connector next to their rules. A POST, because it
 * can sign in to the server with the connection of this person.
 */
export default defineEventHandler(
  async (event): Promise<OrganizationConnectorToolsPayload> => {
    assertConnectorWriteRequest(event)

    const { connector, userId } = await openOrganizationConnector(event)
    const db = useDb()

    await requireFeature(event, 'connectors', null)
    await requireLegalConsent(userId, db)

    const definitions = await loadOrganizationToolDefinitions({
      db,
      userId,
      connector,
      logger: useRequestLogger(event),
    })
    const tools = toOrganizationToolItems(
      definitions,
      await listOrganizationConnectorTools(db, connector),
    )

    if (
      connector.unreviewedSeenAt
      && tools.every(({ change }) => change === 'none')
    ) {
      await clearUnreviewedTools(db, connector)
    }

    return { tools }
  },
)
