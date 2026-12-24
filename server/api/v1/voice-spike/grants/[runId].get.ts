import { createError } from 'evlog'
import { defineEventHandler, getQuery, getRouterParam } from 'nuxt/server'
import { assertSpikeHost, SPIKE_RUN_ID } from '~~/server/utils/voice-spike/access'

/** Public on purpose: the value is encrypted to the runner's one-time key. */
export default defineEventHandler(async (event) => {
  assertSpikeHost(event)

  const runId = getRouterParam(event, 'runId') ?? ''
  const step = Number(getQuery(event).step ?? 0)

  if (!SPIKE_RUN_ID.test(runId) || !Number.isInteger(step)) {
    throw createError({ message: 'Bad request', status: 400 })
  }

  event.res.headers.set('Cache-Control', 'private, no-store')

  return {
    sealed: await useKV().get(`voice-spike:grant:${runId}:${step}`),
  }
})
