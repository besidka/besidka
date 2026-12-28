import { defineEventHandler, setResponseStatus } from 'nuxt/server'
import { z } from 'zod'
import { findConnectorPreset } from '~~/config/connectors-catalog'
import { readConnectorBody } from '~~/server/utils/connectors/body'
import {
  assertCurrentConsentVersion,
  connectorConsentSchema,
  connectorToolModeSchema,
  connectTargetShape,
  resolveNewConnection,
} from '~~/server/utils/connectors/connect-target'
import {
  connectorErrorCodeOf,
  createConnectorError,
} from '~~/server/utils/connectors/errors'
import {
  connectorHeaderAuthSchema,
  connectorLegacyHeaderSchema,
  readConnectorHeaderCredential,
} from '~~/server/utils/connectors/header-auth'
import {
  discoverConnectorAuth,
  verifyConnectorCredentialHeader,
} from '~~/server/utils/connectors/oauth-metadata'
import { requireConnectorAccess } from '~~/server/utils/connectors/route'
import {
  createConnector,
  deleteConnector,
  replaceConnectorCredentials,
} from '~~/server/utils/connectors/store'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  readConnectorGateway,
} from '~~/server/utils/organizations/connector-gateway'

const bodySchema = z.object({
  ...connectTargetShape,
  toolMode: connectorToolModeSchema.optional(),
  consent: connectorConsentSchema,
  auth: connectorHeaderAuthSchema.optional(),
  header: connectorLegacyHeaderSchema.optional(),
})

/**
 * Adds a connector that needs no sign-in or takes a key in a header
 * (docs/connectors.md section 5.1). It is one step: the address, the consent
 * the user ticked and, for a key, the `auth` choice (a bearer token or a
 * custom header; the older `header` pair still works), arrive together. The
 * server sends the probe with the key (or without credentials for a server that
 * needs none) and only when the server answers does it insert the connector
 * row, already `ready`, with the consent and the encrypted key. A rejected
 * key, an unreachable server or a closed dialog leaves nothing behind. An
 * OAuth connector is created by the OAuth callback instead.
 */
export default defineEventHandler(async (event) => {
  const userId = await requireConnectorAccess(event)
  const body = await readConnectorBody(event, bodySchema)
  const db = useDb()
  const logger = useRequestLogger(event)

  await requireLegalConsent(userId, db)

  const target = await resolveNewConnection(event, db, userId, body)
  const preset = target.presetId
    ? findConnectorPreset(target.presetId)
    : undefined

  event.res.headers.set('cache-control', 'no-store')

  if (target.usesOrganizationApp) {
    throw createConnectorError('CONNECTOR_ORGANIZATION_APP_ONLY')
  }

  const credential = readConnectorHeaderCredential(body)

  if (credential && preset && !preset.auth.includes('header')) {
    throw createConnectorError('CONNECTOR_HEADER_INVALID')
  }

  assertCurrentConsentVersion(body.consent)

  function logConsentNotStored() {
    logger.set({
      attributes: {
        legalConsent: {
          action: 'connector-consent-not-stored',
          host: target.host,
          issuerHost: '',
          version: body.consent.version,
        },
      },
    })
  }

  try {
    const gateway = await readConnectorGateway(db, target.organization)

    if (credential) {
      await verifyConnectorCredentialHeader(
        target.url,
        credential,
        logger,
        gateway,
      )
    } else {
      const discovery = await discoverConnectorAuth(target.url, logger, {
        allowOAuth: target.allowOAuth,
        gateway,
      })

      if (discovery.authType !== 'none') {
        throw createConnectorError('CONNECTOR_AUTH_REQUIRED')
      }
    }
  } catch (exception) {
    logConsentNotStored()
    logger.set({
      attributes: {
        connectors: {
          step: 'create',
          code: connectorErrorCodeOf(exception, 'CONNECTOR_DISCOVERY_FAILED'),
          stored: false,
        },
      },
    })

    throw exception
  }

  const connector = await createConnector(db, {
    userId,
    organization: target.organization,
    title: target.title,
    url: target.url,
    slugBase: target.slugBase,
    createdVia: target.createdVia,
    presetId: target.presetId,
    connected: {
      authType: credential ? 'header' : 'none',
      consent: {
        issuerHost: null,
        version: body.consent.version,
        givenAt: new Date(),
      },
      toolMode: body.toolMode,
    },
  })

  if (credential) {
    try {
      await replaceConnectorCredentials(db, {
        userId,
        connectorId: connector.id,
        issuer: '',
        headerName: credential.name,
        headerValue: credential.value,
      })
    } catch (exception) {
      logConsentNotStored()
      await deleteConnector(db, userId, connector.id, logger)

      throw exception
    }
  }

  logger.set({
    attributes: {
      connectors: {
        id: connector.id,
        host: target.host,
        step: 'create',
        authType: connector.authType ?? 'none',
        stored: true,
        lifecycle: [{
          action: 'create',
          directoryId: target.presetId ?? 'custom',
          authType: connector.authType ?? 'none',
        }],
      },
      legalConsent: {
        action: 'connector-granted',
        connectorId: connector.id,
        host: target.host,
        issuerHost: '',
        version: body.consent.version,
      },
    },
  })

  setResponseStatus(event, 201)

  return { connector }
})
