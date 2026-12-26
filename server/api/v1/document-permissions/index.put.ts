import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { DOCUMENT_PERMISSION_NAMES } from '#shared/utils/document-tool-permissions'
import { TOOL_PERMISSION_MODES } from '#shared/utils/tool-approval-policy'
import { assertRequestBodyLength } from '~~/server/utils/artifacts/viewer-storage-request'
import {
  listDocumentPermissions,
  setDocumentPermission,
} from '~~/server/utils/documents/tool-permissions'
import { requireDocumentPermissionsAccess } from '~~/server/utils/documents/tool-permissions-route'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

const BODY_MAX_BYTES = 1024

const bodySchema = z.strictObject({
  tool: z.enum(DOCUMENT_PERMISSION_NAMES),
  mode: z.enum(TOOL_PERMISSION_MODES),
})

/**
 * Sets one of the signed-in user's document and artifact settings
 * (`{ tool, mode }`) and answers with all three, so the client shows what is
 * stored.
 */
export default defineEventHandler(async (event) => {
  const userId = await requireDocumentPermissionsAccess(event, {
    write: true,
  })

  assertRequestBodyLength(event, BODY_MAX_BYTES)

  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request',
      status: 400,
      why: 'The request body does not match the expected fields',
      fix: 'Send one document or artifact setting and a mode',
    })
  }

  await setDocumentPermission(userId, body.data.tool, body.data.mode)

  useRequestLogger(event).set({
    attributes: {
      documentPermissions: {
        action: 'permission-set',
        tool: body.data.tool,
        mode: body.data.mode,
      },
    },
  })

  return { tools: await listDocumentPermissions(userId) }
})
