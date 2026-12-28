import { defineEventHandler } from 'nuxt/server'
import { listConnectorPageItems } from '~~/server/utils/connectors/page'
import { requireConnectorAccess } from '~~/server/utils/connectors/route'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { createConnectorGate } from '~~/server/utils/organizations/connector-rules'
import { resolveRequestSpace } from '~~/server/utils/spaces/request'

/**
 * The account's connectors as safe summaries (no URL, no credentials, no
 * upstream text, no hashes), for the Connectors page and the chat
 * composer's connector picker. In the space of an organization it also says
 * which of them the organization refuses.
 */
export default defineEventHandler(async (event) => {
  const userId = await requireConnectorAccess(event, {
    write: false,
    rateLimit: false,
  })
  const db = useDb()
  const organizationId = await resolveRequestSpace(event, userId)
  const connectors = await listConnectorPageItems(
    db,
    userId,
    organizationId,
  )

  if (organizationId === null) {
    return { connectors, organization: null }
  }

  const gate = await createConnectorGate(db, {
    organizationId,
    userId,
    connectorIds: connectors.map(({ id }) => id),
    logger: useRequestLogger(event),
  })

  return { connectors, organization: gate.notice() }
})
