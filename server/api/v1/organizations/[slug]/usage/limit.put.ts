import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import {
  logOrganizationPolicyChange,
  openOrganizationPolicyChange,
} from '~~/server/utils/organizations/policy-request'
import { monthlyLimitSchema } from '~~/server/utils/organizations/usage-request'
import { setMemberMonthlyLimit } from '~~/server/utils/organizations/usage-store'

/** The monthly limit of everybody without one of their own. */
export default defineEventHandler(async (event) => {
  const change = await openOrganizationPolicyChange(event)
  const body = await readValidatedBody(event, z.strictObject({
    limit: monthlyLimitSchema.nullable(),
  }).safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const { limit } = body.data

  await setMemberMonthlyLimit(useDb(), change, limit)
  logOrganizationPolicyChange(
    event,
    change,
    limit === null ? 'limit-removed' : 'limit-set',
    limit === null ? {} : { amount: limit },
  )

  return { limit }
})
