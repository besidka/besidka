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
    version: z.string().max(64).nullable(),
  }).safeParse)

  if (body.error) {
    throwInvalidAdminBody(body.error.message)
  }

  const { confirmed, version } = body.data
  const result = await setSiteGeminiPaidTier(context, {
    isConfirmed: confirmed,
    version,
  })

  if (result === 'missing') {
    throwAdminError(
      404,
      'Gemini API key not found',
      'The site has no Gemini API key.',
      'Save a Gemini API key first.',
    )
  }

  if (result === 'replaced') {
    throwAdminError(
      409,
      'The Gemini API key was replaced',
      'Another key was saved after this page was opened.',
      'Check the new key, then confirm again.',
    )
  }

  return { paidTierConfirmed: confirmed }
})
