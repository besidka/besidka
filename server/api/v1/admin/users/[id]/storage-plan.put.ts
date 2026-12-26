import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { storagePlanInputSchema } from '#shared/utils/storage-plan'
import { requireAdmin } from '~~/server/utils/features/guards'
import {
  createFeatureAdminWriteContext,
  readAdminIdParam,
  throwInvalidAdminBody,
} from '~~/server/utils/features/admin-request'
import { setUserStoragePlan } from '~~/server/utils/admin/user-storage-plan'

export default defineEventHandler(async (event) => {
  const adminContext = await requireAdmin(event)
  const context = await createFeatureAdminWriteContext(event, adminContext)

  event.res.headers.set('Cache-Control', 'private, no-store')

  const userId = readAdminIdParam(event)
  const body = await readValidatedBody(event, storagePlanInputSchema.safeParse)

  if (body.error) {
    throwInvalidAdminBody(body.error.message)
  }

  const config = useRuntimeConfig()

  return await setUserStoragePlan(
    context,
    useDb(),
    userId,
    body.data,
    Number(config.filesHardMaxStorageBytes) || Number.MAX_SAFE_INTEGER,
  )
})
