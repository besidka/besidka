import { defineEventHandler } from 'nuxt/server'
import { logFeatureAdminRead } from '~~/server/utils/features/admin'
import { requireAdmin } from '~~/server/utils/features/guards'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import {
  listPayingKeyProviders,
  listSiteOffers,
} from '~~/server/utils/site/offers'

/** The offers straight from D1, and the providers whose key can pay. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  event.res.headers.set('Cache-Control', 'private, no-store')

  const db = useDb()
  const [offers, payingProviders] = await Promise.all([
    listSiteOffers(db),
    listPayingKeyProviders(db),
  ])

  logFeatureAdminRead(useRequestLogger(event), 'site-offers', offers.length)

  return { offers, payingProviders }
})
