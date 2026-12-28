import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { isKnownAllowedModelKey } from '#shared/utils/allowed-models'
import { ORGANIZATION_ALLOWED_MODELS_LIMIT } from '#shared/utils/organization-features'
import { ORGANIZATION_HIGHEST_PRICES } from '#shared/utils/organization-models'
import {
  logOrganizationPolicyChange,
  openOrganizationPolicyChange,
} from '~~/server/utils/organizations/policy-request'
import { setOrganizationModels } from '~~/server/utils/organizations/policy-store'

const bodySchema = z.strictObject({
  allowedModels: z.array(z.string().max(400).refine(isKnownAllowedModelKey))
    .min(1)
    .max(ORGANIZATION_ALLOWED_MODELS_LIMIT)
    .transform(allowedModels => [...new Set(allowedModels)])
    .nullable(),
  highestPrice: z.enum(ORGANIZATION_HIGHEST_PRICES).nullable().default(null),
})

/**
 * Saves the models that members can use, or null for every model up to
 * `highestPrice`.
 */
export default defineEventHandler(async (event) => {
  const change = await openOrganizationPolicyChange(event)
  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
      fix: `Choose from 1 to ${ORGANIZATION_ALLOWED_MODELS_LIMIT} models.`,
    })
  }

  const { allowedModels, highestPrice } = body.data

  await setOrganizationModels(useDb(), change, {
    allowedModels,
    highestPrice,
  })
  logOrganizationPolicyChange(
    event,
    change,
    allowedModels
      ? 'models-chosen'
      : highestPrice ? 'price-limited' : 'models-all',
    allowedModels
      ? { models: allowedModels.length }
      : { highestPrice: highestPrice ?? 'any' },
  )

  return { allowedModels, highestPrice: allowedModels ? null : highestPrice }
})
