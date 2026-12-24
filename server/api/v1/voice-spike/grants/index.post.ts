import { defineEventHandler, readBody } from 'nuxt/server'
import { z } from 'zod'
import {
  requireSpikeSession,
  saveSpikeToken,
  SPIKE_RUN_ID,
  SPIKE_TTL_SECONDS,
} from '~~/server/utils/voice-spike/access'

const bodySchema = z.object({
  runId: z.string().regex(SPIKE_RUN_ID),
  step: z.number().int().min(0).max(50),
  tokenHash: z.string().regex(/^[a-f0-9]{64}$/),
  sealed: z.string().max(8_000_000),
})

/** Hands a plan, encrypted to the runner's key, to a run in GitHub Actions. */
export default defineEventHandler(async (event) => {
  const userId = await requireSpikeSession(event)
  const body = bodySchema.parse(await readBody(event))

  await saveSpikeToken(body.tokenHash, userId)
  await useKV().put(
    `voice-spike:grant:${body.runId}:${body.step}`,
    body.sealed,
    { expirationTtl: SPIKE_TTL_SECONDS },
  )

  return { ok: true }
})
