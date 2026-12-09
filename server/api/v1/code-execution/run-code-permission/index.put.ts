import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { TOOL_PERMISSION_MODES } from '#shared/utils/tool-approval-policy'
import { assertRequestBodyLength } from '~~/server/utils/artifacts/viewer-storage-request'
import {
  loadRunCodeRequestMode,
  setRunCodeRequestMode,
} from '~~/server/utils/code-execution/run-code-request'
import { requireRunCodePermissionAccess } from '~~/server/utils/code-execution/run-code-permission-route'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

const BODY_MAX_BYTES = 256

const bodySchema = z.strictObject({
  mode: z.enum(TOOL_PERMISSION_MODES),
})

/**
 * Sets the signed-in user's mode for `request_run_code` (`{ mode }`) and
 * answers with the stored mode.
 */
export default defineEventHandler(async (event) => {
  const userId = await requireRunCodePermissionAccess(event, { write: true })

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

  await setRunCodeRequestMode(userId, body.data.mode)

  useRequestLogger(event).set({
    attributes: {
      runCodeRequest: { action: 'permission-set', mode: body.data.mode },
    },
  })

  return { mode: await loadRunCodeRequestMode(userId) }
})
