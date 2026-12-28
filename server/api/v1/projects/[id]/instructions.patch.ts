import { createError } from 'evlog'
import {
  defineEventHandler,
  readValidatedBody,
} from 'nuxt/server'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { requireLegalConsent } from '~~/server/utils/legal/consent'
import {
  updateProjectInstructions,
} from '~~/server/utils/projects/instructions-update'

export default defineEventHandler(async (event) => {
  const logger = useRequestLogger(event)

  const params = z.object({
    id: z.string().nonempty(),
  }).safeParse(getDecodedRouterParams(event))

  if (params.error) {
    throw createError({
      message: 'Invalid request parameters',
      status: 400,
      why: params.error.message,
    })
  }

  const body = await readValidatedBody(event, z.object({
    instructions: z.string().trim().max(10_000).nullable(),
    version: z.number().int().min(0).optional(),
  }).safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  const db = useDb()
  const userId = parseInt(session.user.id)

  await requireLegalConsent(userId)

  const instructions = body.data.instructions?.trim() || null

  logger.set({
    userId,
    projectId: params.data.id,
    hasInstructions: !!instructions,
  })

  return await updateProjectInstructions(db, userId, params.data.id, {
    instructions,
    version: body.data.version,
  })
})
