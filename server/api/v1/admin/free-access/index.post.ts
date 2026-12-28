import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { adminNewSiteOfferSchema } from '#shared/utils/features/admin-schemas'
import {
  assertFreeAccessOn,
  limitSiteKeyRequests,
} from '~~/server/utils/admin/site-keys'
import {
  createFeatureAdminWriteContext,
  throwInvalidAdminBody,
} from '~~/server/utils/features/admin-request'
import { requireAdmin } from '~~/server/utils/features/guards'
import { assertOfferableModels } from '~~/server/utils/site/offer-models'
import { createSiteOffer } from '~~/server/utils/site/offers'

/** Saves a new offer. It stays closed until the admin opens it. */
export default defineEventHandler(async (event) => {
  const adminContext = await requireAdmin(event)
  const context = await createFeatureAdminWriteContext(event, adminContext)

  await limitSiteKeyRequests(event, adminContext, 'change')

  const body = await readValidatedBody(event, adminNewSiteOfferSchema.safeParse)

  if (body.error) {
    throwInvalidAdminBody(body.error.message)
  }

  await assertFreeAccessOn(event)
  await assertOfferableModels(
    body.data.provider,
    body.data.items,
    context.logger,
  )

  return { offer: await createSiteOffer(context, body.data) }
})
