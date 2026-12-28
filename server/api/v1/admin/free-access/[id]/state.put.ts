import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { adminSiteOfferStateSchema } from '#shared/utils/features/admin-schemas'
import {
  assertFreeAccessOn,
  limitSiteKeyRequests,
} from '~~/server/utils/admin/site-keys'
import {
  createFeatureAdminWriteContext,
  readAdminIdParam,
  throwInvalidAdminBody,
} from '~~/server/utils/features/admin-request'
import { requireAdmin } from '~~/server/utils/features/guards'
import { setSiteOfferState } from '~~/server/utils/site/offers'

/** Opens an offer or stops it. A stop needs nothing but an admin. */
export default defineEventHandler(async (event) => {
  const adminContext = await requireAdmin(event)
  const context = await createFeatureAdminWriteContext(event, adminContext)
  const offerId = readAdminIdParam(event)
  const body = await readValidatedBody(
    event,
    adminSiteOfferStateSchema.safeParse,
  )

  if (body.error) {
    throwInvalidAdminBody(body.error.message)
  }

  const { isOpen } = body.data

  if (isOpen) {
    await limitSiteKeyRequests(event, adminContext, 'change')
    await assertFreeAccessOn(event)
  }

  return await setSiteOfferState(context, offerId, isOpen)
})
