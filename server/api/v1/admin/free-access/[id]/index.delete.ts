import { defineEventHandler, setResponseStatus } from 'nuxt/server'
import { limitSiteKeyRequests } from '~~/server/utils/admin/site-keys'
import {
  createFeatureAdminWriteContext,
  readAdminIdParam,
} from '~~/server/utils/features/admin-request'
import { requireAdmin } from '~~/server/utils/features/guards'
import { deleteSiteOffer } from '~~/server/utils/site/offers'

export default defineEventHandler(async (event) => {
  const adminContext = await requireAdmin(event)
  const context = await createFeatureAdminWriteContext(event, adminContext)

  await limitSiteKeyRequests(event, adminContext, 'change')

  await deleteSiteOffer(context, readAdminIdParam(event))

  return setResponseStatus(event, 204)
})
