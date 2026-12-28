import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { z } from 'zod'
import {
  CONNECTOR_SCOPE_MAX_LENGTH,
  CONNECTOR_URL_MAX_LENGTH,
} from '#shared/utils/connectors-policy'
import {
  CONNECTOR_APP_FIELD_PATTERN,
  CONNECTOR_APP_SCOPES_PATTERN,
  MAX_CONNECTOR_APP_CLIENT_ID_LENGTH,
  MAX_CONNECTOR_APP_SECRET_LENGTH,
} from '#shared/utils/organization-connectors'
import { readConnectorBody } from '~~/server/utils/connectors/body'
import { requireFeature } from '~~/server/utils/features/guards'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  endOrganizationConnections,
} from '~~/server/utils/organizations/connections'
import {
  saveConnectorApp,
} from '~~/server/utils/organizations/connector-app'
import {
  discoverConnectorApp,
} from '~~/server/utils/organizations/connector-app-discovery'
import {
  logOrganizationConnectorChange,
  openOrganizationConnectorChange,
} from '~~/server/utils/organizations/connector-request'

const bodySchema = z.strictObject({
  clientId: z.string().trim()
    .max(MAX_CONNECTOR_APP_CLIENT_ID_LENGTH)
    .regex(CONNECTOR_APP_FIELD_PATTERN),
  clientSecret: z.string().trim()
    .max(MAX_CONNECTOR_APP_SECRET_LENGTH)
    .regex(CONNECTOR_APP_FIELD_PATTERN),
  scopes: z.string().trim()
    .max(CONNECTOR_SCOPE_MAX_LENGTH)
    .regex(CONNECTOR_APP_SCOPES_PATTERN),
  tokenEndpoint: z.string().max(CONNECTOR_URL_MAX_LENGTH),
})

/**
 * Saves the app that the organization registered at the service (BES-827), or
 * puts a new one in its place. The sign-ins that members made another way
 * end. `tokenEndpoint` is the address that the form named as the only one that
 * gets the secret, so a service that names another one now is refused. No
 * answer and no log line ever has the secret.
 */
export default defineEventHandler(async (event) => {
  const { change, connector } = await openOrganizationConnectorChange(event)
  const logger = useRequestLogger(event)
  const body = await readConnectorBody(event, bodySchema)

  await requireFeature(event, 'connectors', null)
  await requireFeature(event, 'connectors.oauth', null)

  const db = useDb()
  const {
    issuer,
    tokenEndpoint,
    tokenEndpointAuthMethod,
  } = await discoverConnectorApp(db, connector, logger)

  if (body.tokenEndpoint !== tokenEndpoint) {
    throw createError({
      message: `${connector.title} changed its sign-in address`,
      status: 409,
      why: 'The secret would go to another address than the page showed.',
      fix: 'Reload the page and check the address. The app was not saved.',
    })
  }

  const scopes = body.scopes.split(/[\s,]+/).filter(Boolean)
  const isSaved = await saveConnectorApp(db, change, connector, {
    issuer,
    tokenEndpoint,
    tokenEndpointAuthMethod,
    clientId: body.clientId,
    clientSecret: body.clientSecret,
    scopes: [...new Set(scopes)].join(' ') || null,
  })

  if (!isSaved) {
    throw createError({
      message: 'The app was not saved',
      status: 409,
      why: `${connector.title} is blocked, not on the list any more, or uses `
        + 'one account for everyone.',
      fix: 'Reload the page.',
    })
  }

  await endOrganizationConnections(db, {
    organizationId: change.organizationId,
    isStrandedOnly: true,
  }, logger)
  logOrganizationConnectorChange(event, change, 'app-saved', {
    connectorId: connector.id,
    host: connector.host,
  })

  return { success: true }
})
