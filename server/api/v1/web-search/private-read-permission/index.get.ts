import { defineEventHandler } from 'nuxt/server'
import { loadWebSearchPrivateReadMode } from '~~/server/utils/search/private-read-permission'
import { requireWebSearchPermissionAccess } from '~~/server/utils/search/private-read-permission-route'

/**
 * The signed-in user's mode for a web search after a private read of the
 * same message: Blocked, Needs approval (`ask`, the default) or Always
 * allow.
 */
export default defineEventHandler(async (event) => {
  const userId = await requireWebSearchPermissionAccess(event, {
    write: false,
  })

  return { mode: await loadWebSearchPrivateReadMode(userId) }
})
