import { defineEventHandler, setResponseStatus } from 'nuxt/server'
import {
  limitSiteKeyRequests,
  readSiteKeyProvider,
} from '~~/server/utils/admin/site-keys'
import { createFeatureAdminWriteContext } from '~~/server/utils/features/admin-request'
import { requireAdmin } from '~~/server/utils/features/guards'
import { deleteSiteKey } from '~~/server/utils/keys/site-store'

export default defineEventHandler(async (event) => {
  const adminContext = await requireAdmin(event)
  const context = await createFeatureAdminWriteContext(event, adminContext)

  await limitSiteKeyRequests(event, adminContext, 'change')

  await deleteSiteKey(context, readSiteKeyProvider(event))

  return setResponseStatus(event, 204)
})
