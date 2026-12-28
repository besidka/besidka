import { defineEventHandler } from 'nuxt/server'
import { logFeatureAdminRead } from '~~/server/utils/features/admin'
import { requireAdmin } from '~~/server/utils/features/guards'
import { listSiteKeys } from '~~/server/utils/keys/site-store'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

/** For which providers the site has a key. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  event.res.headers.set('Cache-Control', 'private, no-store')

  const keys = await listSiteKeys(useDb())

  logFeatureAdminRead(
    useRequestLogger(event),
    'site-keys',
    keys.filter(key => key.hasKey).length,
  )

  return { keys }
})
