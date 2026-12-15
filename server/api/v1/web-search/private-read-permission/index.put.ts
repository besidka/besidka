import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { TOOL_PERMISSION_MODES } from '#shared/utils/tool-approval-policy'
import { assertRequestBodyLength } from '~~/server/utils/artifacts/viewer-storage-request'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  loadWebSearchPrivateReadMode,
  setWebSearchPrivateReadMode,
} from '~~/server/utils/search/private-read-permission'
import { requireWebSearchPermissionAccess } from '~~/server/utils/search/private-read-permission-route'

const BODY_MAX_BYTES = 256

const bodySchema = z.strictObject({
  mode: z.enum(TOOL_PERMISSION_MODES),
})

/**
 * Sets the signed-in user's mode for a web search after a private read of
 * the same message (`{ mode }`) and answers with the stored mode.
 */
export default defineEventHandler(async (event) => {
  const userId = await requireWebSearchPermissionAccess(event, {
    write: true,
  })

  assertRequestBodyLength(event, BODY_MAX_BYTES)

  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request',
      status: 400,
      why: 'The request body does not match the expected fields',
      fix: 'Send one mode: blocked, ask or allow',
    })
  }

  await setWebSearchPrivateReadMode(userId, body.data.mode)

  useRequestLogger(event).set({
    attributes: {
      webSearchPermission: { action: 'permission-set', mode: body.data.mode },
    },
  })

  return { mode: await loadWebSearchPrivateReadMode(userId) }
})
