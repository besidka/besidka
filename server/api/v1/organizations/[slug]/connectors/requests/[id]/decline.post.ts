import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { z } from 'zod'
import { sanitizeConnectorText } from '#shared/utils/connectors-text'
import {
  CONNECTOR_REQUEST_NOTE_MAX_LENGTH,
  MAX_ORGANIZATION_BLOCKED_HOSTS,
} from '#shared/utils/organization-connectors'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  endOrganizationConnections,
} from '~~/server/utils/organizations/connections'
import {
  createConnectorRequestGoneError,
  logOrganizationConnectorChange,
  openConnectorRequestAnswer,
  readConnectorChangeBody,
} from '~~/server/utils/organizations/connector-request'
import { reportAdminChange } from '~~/server/utils/organizations/telemetry/record'
import {
  declineConnectorRequest,
} from '~~/server/utils/organizations/requested-connectors'
import {
  pushConnectorAnswer,
} from '~~/server/utils/organizations/requested-connectors-notify'

const bodySchema = z.strictObject({
  note: z.string().max(CONNECTOR_REQUEST_NOTE_MAX_LENGTH).optional(),
  isBlocking: z.boolean().optional(),
})

/**
 * Declines the request of everybody who asked for this address. It can also
 * block the host, like the page of the blocked addresses does.
 */
export default defineEventHandler(async (event) => {
  const { change, request } = await openConnectorRequestAnswer(event)
  const body = await readConnectorChangeBody(event, bodySchema)
  const { organizationId } = change
  const isBlocking = body.isBlocking ?? false
  const note = sanitizeConnectorText(
    body.note ?? '',
    CONNECTOR_REQUEST_NOTE_MAX_LENGTH,
  )
  const db = useDb()
  const { state, declinedUserIds } = await declineConnectorRequest(
    db,
    change,
    request,
    { note: note || null, isBlocking },
  )

  if (state === 'gone') {
    throw createConnectorRequestGoneError()
  }

  if (state === 'full') {
    throw createError({
      message: 'The list of blocked addresses is full',
      status: 409,
      why: `An organization can block ${MAX_ORGANIZATION_BLOCKED_HOSTS} `
        + 'addresses.',
      fix: 'Unblock one, or decline without a block.',
    })
  }

  pushConnectorAnswer(event, organizationId, declinedUserIds)

  if (isBlocking) {
    await endOrganizationConnections(
      db,
      { organizationId, isStrandedOnly: true },
      useRequestLogger(event),
    )
  }

  logOrganizationConnectorChange(event, change, 'request-declined', {
    people: declinedUserIds.length,
    blocked: isBlocking ? 1 : 0,
    host: request.host,
  })

  if (isBlocking) {
    reportAdminChange(event, change, 'host-blocked', { host: request.host })
  }

  return { success: true }
})
