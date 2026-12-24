import { createError } from 'evlog'
import { defineEventHandler, getRouterParam } from 'nuxt/server'
import { requireSpikeSession } from '~~/server/utils/voice-spike/access'

export default defineEventHandler(async (event) => {
  const userId = await requireSpikeSession(event)
  const name = getRouterParam(event, 'name') ?? ''
  const bytes = await useKV().get(
    `voice-spike:result:${userId}:${name}`,
    'arrayBuffer',
  )

  if (!bytes) {
    throw createError({ message: 'Not found', status: 404 })
  }

  return new Response(bytes, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Cache-Control': 'private, no-store',
    },
  })
})
