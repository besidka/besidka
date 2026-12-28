import { requireFeature } from '~~/server/utils/features/guards'
import { createError } from 'evlog'
import { defineEventHandler } from 'nuxt/server'
import { z } from 'zod'
import { CONNECTORS_PER_SPACE } from '#shared/utils/connectors-policy'
import { readConnectorBody } from '~~/server/utils/connectors/body'
import {
  listSelectableChatConnectorIds,
  persistChatConnectorSelection,
  resolveConnectorSelection,
} from '~~/server/utils/connectors/chat-selection'
import { createConnectorError } from '~~/server/utils/connectors/errors'
import { requireConnectorAccess } from '~~/server/utils/connectors/route'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  listRefusedConnectorIds,
} from '~~/server/utils/organizations/connector-rules'
import { listSpaceConnectors } from '~~/server/utils/organizations/shared-connections'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

const bodySchema = z.object({
  connectorIds: z.array(z.string().max(64)).max(CONNECTORS_PER_SPACE),
  offConnectorIds: z.array(z.string().max(64)).max(CONNECTORS_PER_SPACE)
    .optional(),
})

/**
 * Replaces the set of connectors this chat has switched on and, with
 * `offConnectorIds`, the set it has switched off (docs/connectors.md
 * section 6.1). Every on id must be a connector of the account that is on
 * and connected; at most five can be on at once, without those that the
 * organization of the chat refuses. Off ids must be the
 * account's connectors; an off always wins over an on.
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

  const userId = await requireConnectorAccess(event, { selection: true })
  const body = await readConnectorBody(event, bodySchema)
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
    connectorIds: connectors.map(connector => connector.id),
    logger,
  })
  const selection = resolveConnectorSelection(
    connectors,
    body.connectorIds,
    refusedIds,
  )

  const knownIds = new Set(connectors.map(connector => connector.id))
  const offIds = body.offConnectorIds
    ? [...new Set(body.offConnectorIds)]
    : undefined

  if (
    selection.unknownIds.length > 0
    || offIds?.some(connectorId => !knownIds.has(connectorId))
  ) {
    throw createConnectorError('CONNECTOR_NOT_FOUND')
  }

  if (selection.skipped.length > 0) {
    throw createConnectorError('CONNECTOR_NOT_READY')
  }

  if (selection.overCap.length > 0) {
    throw createError({
      message: 'Too many connectors for one chat',
      status: 409,
      code: 'CONNECTORS_PER_CHAT_LIMIT',
      why: 'A chat can use at most 5 connectors at a time',
      fix: 'Switch one off before turning another on',
    })
  }

  const selectedIds = selection.selected
    .map(connector => connector.id)
    .filter(connectorId => !offIds?.includes(connectorId))

  await persistChatConnectorSelection(db, {
    userId,
    chatPublicId: chat.id,
    selectedIds,
    connectors,
    ...(offIds ? { offIds } : {}),
  })

  logger.set({
    attributes: {
      connectors: {
        step: 'chat-selection',
        selected: selectedIds.length,
        off: offIds?.length ?? 0,
      },
    },
  })

  return await listSelectableChatConnectorIds(
    db,
    userId,
    chat,
    refusedIds,
  )
})
