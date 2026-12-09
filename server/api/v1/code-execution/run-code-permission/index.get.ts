import { defineEventHandler } from 'nuxt/server'
import { loadRunCodeRequestMode } from '~~/server/utils/code-execution/run-code-request'
import { requireRunCodePermissionAccess } from '~~/server/utils/code-execution/run-code-permission-route'

/**
 * The signed-in user's mode for `request_run_code`: Never (`blocked`), Ask
 * each time (`ask`, the default) or Always allow (`allow`).
 */
export default defineEventHandler(async (event) => {
  const userId = await requireRunCodePermissionAccess(event, { write: false })

  return { mode: await loadRunCodeRequestMode(userId) }
})
