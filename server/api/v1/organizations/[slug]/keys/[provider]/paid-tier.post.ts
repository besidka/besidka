import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import {
  setOrganizationGeminiPaidTier,
} from '~~/server/utils/keys/organization-store'
import {
  assertOrganizationKeyProvider,
  logOrganizationKeyChange,
  openOrganizationKeyChange,
} from '~~/server/utils/organizations/keys'

/**
 * Records or withdraws the statement of an owner or admin that the Gemini
 * key is on a project with billing. Chats with Google data use Gemini only
 * then. Replacing the key clears it.
 */
export default defineEventHandler(async (event) => {
  const change = await openOrganizationKeyChange(event)

  assertOrganizationKeyProvider(event, 'google')

  const body = await readValidatedBody(event, z.object({
    confirmed: z.boolean(),
  }).safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const { confirmed } = body.data

  if (!await setOrganizationGeminiPaidTier(useDb(), change, confirmed)) {
    throw createError({
      message: 'Gemini API key not found',
      status: 404,
      why: 'The organization has no Gemini API key.',
      fix: 'Save a Gemini API key first.',
    })
  }

  logOrganizationKeyChange(
    event,
    change,
    confirmed ? 'paid-tier-confirmed' : 'paid-tier-withdrawn',
    'google',
  )

  return { paidTierConfirmed: confirmed }
})
