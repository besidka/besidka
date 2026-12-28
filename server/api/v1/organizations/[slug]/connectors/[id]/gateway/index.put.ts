import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { z } from 'zod'
import {
  CONNECTOR_HEADER_VALUE_MAX_BYTES,
  isGatewayHeaderName,
} from '#shared/utils/connectors-policy'
import {
  MAX_CONNECTOR_GATEWAY_HEADERS,
  ORGANIZATION_CONNECTOR_KEY_MIN_LENGTH,
} from '#shared/utils/organization-connectors'
import { readConnectorBody } from '~~/server/utils/connectors/body'
import { isValidConnectorHeader } from '~~/server/utils/connectors/credentials'
import {
  connectorErrorCodeOf,
  createConnectorError,
} from '~~/server/utils/connectors/errors'
import { requireFeature } from '~~/server/utils/features/guards'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  checkConnectorGateway,
  saveConnectorGateway,
} from '~~/server/utils/organizations/connector-gateway'
import {
  logOrganizationConnectorChange,
  openOrganizationConnectorChange,
} from '~~/server/utils/organizations/connector-request'
import {
  canHaveGateway,
} from '~~/server/utils/organizations/connector-store'

const bodySchema = z.strictObject({
  headers: z.array(z.strictObject({
    name: z.string().trim(),
    value: z.string().trim().max(CONNECTOR_HEADER_VALUE_MAX_BYTES),
  })).min(1).max(MAX_CONNECTOR_GATEWAY_HEADERS),
})

type GatewayHeaders = z.infer<typeof bodySchema>['headers']

function assertUsableHeaders(headers: GatewayHeaders): void {
  if (headers.some(({ name }) => !isGatewayHeaderName(name))) {
    throw createError({
      message: 'This header name cannot be used for a gateway',
      status: 400,
      why: 'Names such as Authorization belong to the sign-in of each person '
        + 'or to the request itself.',
      fix: 'Set up another name at the gateway.',
    })
  }

  if (headers.some(({ name, value }) => {
    return !isValidConnectorHeader(name, value)
  })) {
    throw createConnectorError('CONNECTOR_HEADER_INVALID')
  }

  const names = new Set(headers.map(({ name }) => name.toLowerCase()))

  if (names.size < headers.length) {
    throw createError({
      message: 'Both headers have the same name',
      status: 400,
    })
  }

  if (headers.some(({ value }) => {
    return value.length < ORGANIZATION_CONNECTOR_KEY_MIN_LENGTH
  })) {
    throw createError({
      message: 'This value is too short',
      status: 400,
      why: 'Besidka takes the values out of the answers of the server, and '
        + 'cannot do it for a short one. Each one needs at least '
        + `${ORGANIZATION_CONNECTOR_KEY_MIN_LENGTH} characters.`,
    })
  }
}

/**
 * Saves the headers that a gateway in front of this connector asks for
 * (BES-829), or puts new ones in their place, after the gateway let a request
 * with them through. The sign-ins of the members stay. No answer and no log
 * line ever has a value.
 */
export default defineEventHandler(async (event) => {
  const { change, connector } = await openOrganizationConnectorChange(event)
  const logger = useRequestLogger(event)
  const { headers } = await readConnectorBody(event, bodySchema)

  await requireFeature(event, 'connectors', null)

  if (!canHaveGateway(connector)) {
    throw createError({
      message: `${connector.title} has no gateway of your company`,
      status: 409,
      why: 'It is a public service, so nothing of yours stands in front of '
        + 'it.',
    })
  }

  assertUsableHeaders(headers)

  let gateway: Awaited<ReturnType<typeof checkConnectorGateway>>

  try {
    gateway = await checkConnectorGateway(
      await useDecryptText(connector.urlEncrypted),
      headers,
      logger,
    )
  } catch (exception) {
    logger.set({
      attributes: {
        organizationConnectorGateway: {
          code: connectorErrorCodeOf(exception, 'CONNECTOR_DISCOVERY_FAILED'),
        },
      },
    })

    throw exception
  }

  if (!await saveConnectorGateway(useDb(), change, connector, gateway)) {
    throw createError({
      message: `${connector.title} is blocked or not on the list any more`,
      status: 409,
      fix: 'Reload the page. The headers were not saved.',
    })
  }

  logOrganizationConnectorChange(event, change, 'gateway-saved', {
    connectorId: connector.id,
    host: connector.host,
  })

  return { success: true }
})
