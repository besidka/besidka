import { defineEventHandler, setResponseStatus } from 'nuxt/server'
import {
  assertFreeAccessOn,
  limitSiteKeyRequests,
  readSiteKeyProvider,
} from '~~/server/utils/admin/site-keys'
import { createFeatureAdminWriteContext } from '~~/server/utils/features/admin-request'
import { requireAdmin } from '~~/server/utils/features/guards'
import { readKeyValue } from '~~/server/utils/keys/input'
import { saveSiteKey } from '~~/server/utils/keys/site-store'

/** Adds or replaces a key. The answer never repeats it. */
export default defineEventHandler(async (event) => {
  const adminContext = await requireAdmin(event)
  const context = await createFeatureAdminWriteContext(event, adminContext)

  await limitSiteKeyRequests(event, adminContext, 'change')

  const provider = readSiteKeyProvider(event)

  await assertFreeAccessOn(event)

  const value = await readKeyValue(event, provider)

  await saveSiteKey(context, {
    provider,
    encryptedApiKey: await useEncryptText(value),
  })

  return setResponseStatus(event, 204)
})
