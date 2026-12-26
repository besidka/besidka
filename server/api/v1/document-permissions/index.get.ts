import { defineEventHandler } from 'nuxt/server'
import { listDocumentPermissions } from '~~/server/utils/documents/tool-permissions'
import { requireDocumentPermissionsAccess } from '~~/server/utils/documents/tool-permissions-route'

/**
 * The signed-in user's settings for the document and artifact tools of a
 * chat: Blocked, Needs approval (`ask`) or Always allow. `isDefault` is true
 * for a setting the user never chose.
 */
export default defineEventHandler(async (event) => {
  const userId = await requireDocumentPermissionsAccess(event, {
    write: false,
  })

  return { tools: await listDocumentPermissions(userId) }
})
