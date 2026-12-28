import { defineEventHandler } from 'nuxt/server'
import { z } from 'zod'
import { CONNECTOR_TITLE_MAX_LENGTH } from '#shared/utils/connectors-policy'
import { sanitizeConnectorText } from '#shared/utils/connectors-text'
import {
  addConnectorToList,
  openConnectorRequestAnswer,
  readConnectorChangeBody,
} from '~~/server/utils/organizations/connector-request'

const bodySchema = z.strictObject({
  title: z.string().max(CONNECTOR_TITLE_MAX_LENGTH).optional(),
})

/**
 * Puts the requested connector on the list. The address stays on the server,
 * because it can hold a secret. Everybody who asked for it is approved.
 */
export default defineEventHandler(async (event) => {
  const { change, request } = await openConnectorRequestAnswer(event)
  const body = await readConnectorChangeBody(event, bodySchema)
  const title = sanitizeConnectorText(
    body.title ?? '',
    CONNECTOR_TITLE_MAX_LENGTH,
  )

  await addConnectorToList(event, change, {
    url: await useDecryptText(request.urlEncrypted),
    host: request.host,
    title: title || request.title,
    presetId: request.presetId,
  })

  return { success: true }
})
