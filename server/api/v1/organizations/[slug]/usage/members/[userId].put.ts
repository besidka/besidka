import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { getOrganizationRole } from '~~/server/utils/organizations/access'
import {
  logOrganizationPolicyChange,
  openOrganizationPolicyChange,
} from '~~/server/utils/organizations/policy-request'
import { monthlyLimitSchema } from '~~/server/utils/organizations/usage-request'
import { setOwnMonthlyLimit } from '~~/server/utils/organizations/usage-store'

const paramsSchema = z.object({
  userId: z.coerce.number().int().positive(),
})

function createNotMemberError() {
  return createError({
    message: 'This person is not a member of the organization',
    status: 404,
  })
}

/**
 * The monthly limit of one member: an amount, null for no limit, or the one
 * of the organization. Only an owner changes the limit of an owner.
 */
export default defineEventHandler(async (event) => {
  const change = await openOrganizationPolicyChange(event)
  const params = paramsSchema.safeParse(getDecodedRouterParams(event))
  const body = await readValidatedBody(event, z.strictObject({
    limit: z.union([z.literal('default'), monthlyLimitSchema.nullable()]),
  }).safeParse)

  if (params.error || body.error) {
    throw createError({
      message: params.error ? 'Invalid user' : 'Invalid request body',
      status: 400,
      why: (params.error ?? body.error)?.message,
    })
  }

  const db = useDb()
  const { limit } = body.data
  const [role, actorRole] = await Promise.all([
    getOrganizationRole(db, params.data.userId, change.organizationId),
    getOrganizationRole(db, change.actorUserId, change.organizationId),
  ])

  if (!role) {
    throw createNotMemberError()
  }

  if (role === 'owner' && actorRole !== 'owner') {
    throw createError({
      message: 'Only an owner can change the limit of an owner',
      status: 403,
      code: 'NOT_AN_ORGANIZATION_OWNER',
    })
  }

  if (!await setOwnMonthlyLimit(db, change, params.data.userId, limit)) {
    throw createNotMemberError()
  }

  logOrganizationPolicyChange(
    event,
    change,
    limit === 'default'
      ? 'member-limit-default'
      : limit === null ? 'member-limit-none' : 'member-limit-set',
    {
      memberUserId: params.data.userId,
      ...(typeof limit === 'number' ? { amount: limit } : {}),
    },
  )

  return { limit }
})
