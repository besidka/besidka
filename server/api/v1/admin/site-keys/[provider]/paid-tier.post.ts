import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import {
  assertSiteKeyProvider,
  limitSiteKeyRequests,
} from '~~/server/utils/admin/site-keys'
import { throwAdminError } from '~~/server/utils/features/admin'
import {
  createFeatureAdminWriteContext,
  throwInvalidAdminBody,
} from '~~/server/utils/features/admin-request'
import { requireAdmin } from '~~/server/utils/features/guards'
import { setSiteGeminiPaidTier } from '~~/server/utils/keys/site-store'

/**
 * Records or withdraws the statement of an admin that the Gemini key is on a
 * project with billing. Replacing the key clears it.
 */
export default defineEventHandler(async (event) => {
  const adminContext = await requireAdmin(event)
  const context = await createFeatureAdminWriteContext(event, adminContext)

  await limitSiteKeyRequests(event, adminContext, 'change')
  assertSiteKeyProvider(event, 'google')

  const body = await readValidatedBody(event, z.strictObject({
    confirmed: z.boolean(),
  }).safeParse)

  if (body.error) {
    throwInvalidAdminBody(body.error.message)
  }

  const { confirmed } = body.data

  if (!await setSiteGeminiPaidTier(context, confirmed)) {
    throwAdminError(
      404,
      'Gemini API key not found',
      'The site has no Gemini API key.',
      'Save a Gemini API key first.',
    )
  }

  return { paidTierConfirmed: confirmed }
})
