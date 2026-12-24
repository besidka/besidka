import { defineEventHandler, readBody } from 'nuxt/server'
import { z } from 'zod'
import {
  readSpikeProviderKey,
  requireSpikeToken,
  throwSpikeProviderError,
} from '~~/server/utils/voice-spike/access'

const GOOGLE_API = 'https://generativelanguage.googleapis.com/v1beta'

const bodySchema = z.discriminatedUnion('provider', [
  z.object({
    provider: z.literal('openai'),
    sdp: z.string().max(40_000),
    session: z.looseObject({
      model: z.enum(['gpt-live-1.1', 'gpt-live-1.2']),
    }),
  }),
  z.object({
    provider: z.literal('google'),
    session: z.looseObject({
      model: z.literal('gemini-live-1'),
    }),
  }),
])

/**
 * Starts a call with the user's own key. OpenAI answers the browser's SDP
 * offer here. For Google the browser gets a token that works for this one
 * interaction and sends its offer to Google by itself. The key never leaves
 * the Worker, and neither provider stores the call.
 */
export default defineEventHandler(async (event) => {
  const userId = await requireSpikeToken(event, { countCall: true })
  const body = bodySchema.parse(await readBody(event))
  const apiKey = await readSpikeProviderKey(userId, body.provider)

  event.res.headers.set('Cache-Control', 'private, no-store')

  if (body.provider === 'openai') {
    const response = await fetch('https://api.openai.com/v1/live/sessions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        session: {
          ...body.session,
          store: false,
          delegation: { type: 'client' },
        },
        transport: { type: 'webrtc', sdp: body.sdp },
      }),
    })

    if (!response.ok) {
      return await throwSpikeProviderError('openai session', response)
    }

    const result = await response.json() as {
      session: { id: string }
      transport: { sdp: string }
    }

    return { id: result.session.id, sdp: result.transport.sdp }
  }

  const headers = {
    'x-goog-api-key': apiKey,
    'Content-Type': 'application/json',
  }
  const created = await fetch(`${GOOGLE_API}/interactions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ ...body.session, store: false }),
  })

  if (!created.ok) {
    return await throwSpikeProviderError('google interaction', created)
  }

  const interaction = await created.json() as { id: string }
  const minted = await fetch(
    `${GOOGLE_API}/interactions/${interaction.id}/auth_tokens`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        expire_time: new Date(Date.now() + 10 * 60_000).toISOString(),
      }),
    },
  )

  if (!minted.ok) {
    return await throwSpikeProviderError('google token', minted)
  }

  const token = await minted.json() as { auth_token: string }

  return { id: interaction.id, authToken: token.auth_token }
})
