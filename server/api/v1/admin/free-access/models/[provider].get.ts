import { defineEventHandler } from 'nuxt/server'
import { readSiteKeyProvider } from '~~/server/utils/admin/site-keys'
import { logFeatureAdminRead } from '~~/server/utils/features/admin'
import { requireAdmin } from '~~/server/utils/features/guards'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { listOfferableModels } from '~~/server/utils/site/offer-models'

/** The models that an offer of this provider can open. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  event.res.headers.set('Cache-Control', 'private, no-store')

  const logger = useRequestLogger(event)
  const models = await listOfferableModels(readSiteKeyProvider(event), logger)

  logFeatureAdminRead(logger, 'site-offer-models', models.length)

  return { models }
})
