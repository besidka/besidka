import { defineEventHandler } from 'nuxt/server'
import {
  connectTargetSchema,
  resolveNewConnection,
} from '~~/server/utils/connectors/connect-target'
import { readConnectorBody } from '~~/server/utils/connectors/body'
import { issuerHostOf } from '~~/server/utils/connectors/consent'
import { connectorErrorCodeOf } from '~~/server/utils/connectors/errors'
import { discoverConnectorAuth } from '~~/server/utils/connectors/oauth-metadata'
import { requireConnectorAccess } from '~~/server/utils/connectors/route'
import { findConnectorPreset } from '~~/config/connectors-catalog'
import { evaluateFeatureForEvent } from '~~/server/utils/features/context'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  readConnectorGateway,
} from '~~/server/utils/organizations/connector-gateway'

/**
 * The first step of adding a connector (docs/connectors.md sections 5.1 and
 * 5.2): nothing exists yet, so nothing is stored here, not a row, not a KV
 * entry. The address is checked, the per-user cap is checked before any
 * request goes out, and the same unauthenticated probe and OAuth discovery
 * as the Connect step run. The answer names what the consent screen shows:
 * the host, the issuer host when it differs, the auth kind, the notice of a
 * preset and the title and preset the connector would get. The sign-up
 * consent is required like on the other write routes, and the OAuth metadata
 * requests are made only for an account that has `connectors.oauth`; without
 * it a 401 answers as a key.
 */
export default defineEventHandler(async (event) => {
  const userId = await requireConnectorAccess(event)
  const body = await readConnectorBody(event, connectTargetSchema)
  const db = useDb()
  const logger = useRequestLogger(event)

  event.res.headers.set('cache-control', 'no-store')

  await requireLegalConsent(userId, db)

  const target = await resolveNewConnection(event, db, userId, body)

  const usesOrganizationApp = target.usesOrganizationApp === true
  const isOAuthEnabled = target.allowOAuth
    && (await evaluateFeatureForEvent(event, 'connectors.oauth', null)).active

  let discovery: Awaited<ReturnType<typeof discoverConnectorAuth>>

  try {
    discovery = await discoverConnectorAuth(target.url, logger, {
      allowOAuth: isOAuthEnabled,
      gateway: await readConnectorGateway(db, target.organization),
    })
  } catch (exception) {
    logger.set({
      attributes: {
        connectors: {
          step: 'create-discover',
          code: connectorErrorCodeOf(exception, 'CONNECTOR_DISCOVERY_FAILED'),
          stored: false,
        },
      },
    })

    throw exception
  }

  const issuerHost = discovery.authType === 'oauth'
    ? issuerHostOf(discovery.oauth.issuer)
    : null
  const preset = target.presetId
    ? findConnectorPreset(target.presetId)
    : undefined

  logger.set({
    attributes: {
      connectors: {
        host: target.host,
        step: 'create-discover',
        authType: discovery.authType,
        stored: false,
      },
    },
  })

  return {
    authType: discovery.authType,
    host: target.host,
    title: target.title,
    presetId: target.presetId,
    issuerHost,
    issuerDiffers: issuerHost !== null && issuerHost !== target.host,
    notice: usesOrganizationApp ? null : preset?.notice ?? null,
    headerName: preset?.headerName ?? null,
    headerNames: target.headerNames,
    usesOrganizationApp,
  }
})
