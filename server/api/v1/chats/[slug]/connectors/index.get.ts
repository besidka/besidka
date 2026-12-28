import { requireFeature } from '~~/server/utils/features/guards'
import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { z } from 'zod'
import { listSelectableChatConnectorIds } from '~~/server/utils/connectors/chat-selection'
import { requireConnectorAccess } from '~~/server/utils/connectors/route'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  listRefusedConnectorIds,
} from '~~/server/utils/organizations/connector-rules'
import { listSpaceConnectors } from '~~/server/utils/organizations/shared-connections'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

/**
 * The connector ids this chat has switched on, and the ids it has switched
 * off, as stored per chat so that every device sees the same choice. On
 * ids of connectors that are off, not connected or past the per-send cap
 * are left out, so a client never holds an id it cannot select.
 */
export default defineEventHandler(async (event) => {
  const params = z.object({
    slug: z.ulid(),
  }).safeParse(getDecodedRouterParams(event))

  if (params.error) {
    throw createError({
      message: 'Invalid request parameters',
      status: 400,
      why: params.error.message,
    })
  }

  const userId = await requireConnectorAccess(event, {
    write: false,
    rateLimit: false,
  })
  const db = useDb()
  const chat = await db.query.chats.findFirst({
    where: { slug: params.data.slug, userId, RAW: isInReachableSpace },
    columns: { id: true, organizationId: true },
  })

  if (!chat) {
    throw createError({
      message: 'Chat not found.',
      status: 404,
    })
  }

  await requireFeature(event, 'connectors', chat.organizationId)

  const logger = useRequestLogger(event)
  const connectors = await listSpaceConnectors(db, {
    organizationId: chat.organizationId,
    userId,
  }, logger)
  const refusedIds = await listRefusedConnectorIds(db, {
    organizationId: chat.organizationId,
    userId,
    connectorIds: connectors.map(({ id }) => id),
    logger,
  })

  return await listSelectableChatConnectorIds(
    db,
    userId,
    chat,
    refusedIds,
  )
})
