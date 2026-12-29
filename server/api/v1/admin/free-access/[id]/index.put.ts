import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { adminSiteOfferSchema } from '#shared/utils/features/admin-schemas'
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
import { assertOfferableModels } from '~~/server/utils/site/offer-models'
import { requireSiteOffer, updateSiteOffer } from '~~/server/utils/site/offers'

/** Saves the models and the days. An open offer changes at once. */
export default defineEventHandler(async (event) => {
  const adminContext = await requireAdmin(event)
  const context = await createFeatureAdminWriteContext(event, adminContext)

  await limitSiteKeyRequests(event, adminContext, 'change')

  const offerId = readAdminIdParam(event)
  const body = await readValidatedBody(event, adminSiteOfferSchema.safeParse)

  if (body.error) {
    throwInvalidAdminBody(body.error.message)
  }

  await assertFreeAccessOn(event)

  const saved = await requireSiteOffer(context.db, offerId)

  await assertOfferableModels(saved.provider, body.data.items, context.logger)

  return await updateSiteOffer(context, saved, body.data)
})
