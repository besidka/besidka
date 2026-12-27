import { createError } from 'evlog'
import { z } from 'zod'
import { and, eq } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
import { defineEventHandler, readBody } from 'nuxt/server'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

const paramsSchema = z.object({
  id: z.string().min(1),
})

const bodySchema = z.object({
  name: z.string().min(1).max(255),
})

export default defineEventHandler(async (event) => {
  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  const params = paramsSchema.safeParse(event.context.params)

  if (!params.success) {
    throw createError({
      message: 'Invalid request parameters',
      status: 400,
      why: params.error.message,
    })
  }

  const rawBody = await readBody(event)
  const body = bodySchema.safeParse(rawBody)

  if (!body.success) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const { id } = params.data
  const { name } = body.data
  const userId = parseInt(session.user.id)
  const db = useDb()

  const result = await db
    .update(schema.files)
    .set({ name })
    .where(and(
      eq(schema.files.id, id),
      eq(schema.files.userId, userId),
      isInReachableSpace(schema.files),
    ))
    .returning({
      id: schema.files.id,
      name: schema.files.name,
    })
    .get()

  if (!result) {
    throw createError({
      message: 'File not found',
      status: 404,
    })
  }

  return result
})
