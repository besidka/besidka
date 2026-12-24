import { createError } from 'evlog'
import { defineEventHandler, getRouterParam } from 'nuxt/server'
import {
  requireSpikeToken,
  SPIKE_TTL_SECONDS,
} from '~~/server/utils/voice-spike/access'

const MAX_BYTES = 20 * 1024 * 1024

export default defineEventHandler(async (event) => {
  const userId = await requireSpikeToken(event)
  const name = getRouterParam(event, 'name') ?? ''
  const bytes = await event.req.arrayBuffer()

  if (!/^[\w.-]{1,120}$/.test(name) || bytes.byteLength > MAX_BYTES) {
    throw createError({ message: 'Bad request', status: 400 })
  }

  await useKV().put(`voice-spike:result:${userId}:${name}`, bytes, {
    expirationTtl: SPIKE_TTL_SECONDS * 6,
  })

  return { ok: true }
})
