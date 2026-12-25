import { defineEventHandler, readBody } from 'nuxt/server'
import { z } from 'zod'
import {
  readSpikeJson,
  readSpikeKey,
  requireSpikeSession,
} from '~~/server/utils/voice-spike/access'

const GOOGLE_API = 'https://generativelanguage.googleapis.com/v1beta'

const bodySchema = z.discriminatedUnion('provider', [
  z.object({
    provider: z.literal('google'),
    session: z.looseObject({ model: z.literal('gemini-live-1') }),
  }),
  z.object({ provider: z.literal('xai') }),
  z.object({
    provider: z.literal('vercel'),
    model: z.string().max(100),
    routeKind: z.enum(['live', 'realtime']).optional(),
  }),
])

/** Short-lived tokens for one session each. The keys stay in the Worker. */
export default defineEventHandler(async (event) => {
  const userId = await requireSpikeSession(event)
  const body = bodySchema.parse(await readBody(event))
  const apiKey = await readSpikeKey(userId, body.provider)

  if (body.provider === 'google') {
    const headers = {
      'x-goog-api-key': apiKey,
      'Content-Type': 'application/json',
    }
    const { id } = await readSpikeJson('interaction', await fetch(
      `${GOOGLE_API}/interactions`,
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...body.session, store: false }),
      },
    ))
    const token = await readSpikeJson('token', await fetch(
      `${GOOGLE_API}/interactions/${id}/auth_tokens`,
      { method: 'POST', headers, body: '{}' },
    ))

    return { id, token: token.auth_token }
  }

  const headers = {
    'Authorization': `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  }

  if (body.provider === 'xai') {
    return await readSpikeJson('xai token', await fetch(
      'https://api.grok.com/v1/realtime/client_secrets',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({ expires_after: { seconds: 300 } }),
      },
    ))
  }

  return await readSpikeJson('vercel token', await fetch(
    'https://ai-gateway.vercel.sh/v1/realtime/client-secrets',
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ model: body.model, routeKind: body.routeKind }),
    },
  ))
})
