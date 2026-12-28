import type { OrganizationConnectorAppSetup } from '#shared/types/organization-connectors.d'
import { defineEventHandler } from 'nuxt/server'
import { connectorRedirectUri } from '~~/server/utils/connectors/client-metadata'
import { assertConnectorWriteRequest } from '~~/server/utils/connectors/route'
import { requireFeature } from '~~/server/utils/features/guards'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  discoverConnectorApp,
} from '~~/server/utils/organizations/connector-app-discovery'
import {
  openOrganizationConnector,
} from '~~/server/utils/organizations/connector-request'
import { resolveRequestPublicOrigin } from '~~/server/utils/request-public-origin'

/**
 * What the form of a new app shows: the redirect address, where the secret
 * goes, and the scopes that only read. A POST, because it asks the service.
 */
export default defineEventHandler(
  async (event): Promise<OrganizationConnectorAppSetup> => {
    assertConnectorWriteRequest(event)

    const { connector } = await openOrganizationConnector(event)

    await requireFeature(event, 'connectors', null)
    await requireFeature(event, 'connectors.oauth', null)

    const { tokenEndpoint, suggestedScopes } = await discoverConnectorApp(
      useDb(),
      connector,
      useRequestLogger(event),
    )

    event.res.headers.set('cache-control', 'no-store')

    return {
      redirectUrl: connectorRedirectUri(resolveRequestPublicOrigin(event)),
      tokenEndpoint,
      suggestedScopes,
    }
  },
)
