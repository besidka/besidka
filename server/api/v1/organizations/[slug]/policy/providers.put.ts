import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { isOrganizationModelProvider } from '#shared/utils/organization-models'
import {
  logOrganizationPolicyChange,
  openOrganizationPolicyChange,
} from '~~/server/utils/organizations/policy-request'
import { setOrganizationProvidersShown } from '~~/server/utils/organizations/policy-store'

const bodySchema = z.strictObject({
  /** Ids of keys, such as `openai` and `vercel-gateway`. */
  providers: z.array(z.string().refine(isOrganizationModelProvider))
    .min(1)
    .transform(providers => [...new Set(providers)]),
  isShown: z.boolean(),
})

/**
 * Hides providers and gateways from the members, or shows them again. Nothing
 * runs on the key of a hidden one, also not dictation or deep research.
 */
export default defineEventHandler(async (event) => {
  const change = await openOrganizationPolicyChange(event)
  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const { isShown, providers } = body.data

  await setOrganizationProvidersShown(useDb(), change, providers, isShown)
  logOrganizationPolicyChange(
    event,
    change,
    isShown ? 'provider-on' : 'provider-off',
    { providers: providers.join(',') },
  )

  return { providers, isShown }
})
