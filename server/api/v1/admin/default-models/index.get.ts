import { defineEventHandler } from 'nuxt/server'
import { logFeatureAdminRead } from '~~/server/utils/features/admin'
import { requireAdmin } from '~~/server/utils/features/guards'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { selectDefaultModels } from '~~/server/utils/site/default-models'

/** The saved models straight from D1, also those that have retired. */
export default defineEventHandler(async (event) => {
  await requireAdmin(event)

  event.res.headers.set('Cache-Control', 'private, no-store')

  const models = await selectDefaultModels(useDb())

  logFeatureAdminRead(
    useRequestLogger(event),
    'default-models',
    Object.keys(models).length,
  )

  return { models }
})
