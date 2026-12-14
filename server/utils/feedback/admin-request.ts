import type { RequestEvent } from 'nuxt/server'
import { createError } from 'evlog'
import { z } from 'zod'
import { parseFeedbackReference } from '~~/server/utils/feedback/admin'
import { isFeedbackImageName } from '~~/server/utils/feedback/images'
import { getDecodedRouterParams } from '~~/server/utils/http/get-decoded-router-params'

const paramsSchema = z.object({
  id: z.string().trim().min(1).max(64),
  name: z.string().max(64).optional(),
})

function readParams(event: RequestEvent) {
  const params = paramsSchema.safeParse(getDecodedRouterParams(event))

  if (params.error) {
    throw createError({
      message: 'Invalid request parameters',
      status: 400,
      why: params.error.message,
    })
  }

  return params.data
}

/**
 * The `fb_` reference in the route, decoded to the row id (404 when it
 * does not decode).
 */
export function readFeedbackReferenceParam(event: RequestEvent): number {
  return parseFeedbackReference(readParams(event).id)
}

export function readFeedbackImageNameParam(event: RequestEvent): string {
  const name = readParams(event).name ?? ''

  if (!isFeedbackImageName(name)) {
    throw createError({
      message: 'Screenshot not found',
      status: 404,
      why: 'The screenshot name is not valid',
    })
  }

  return name
}
