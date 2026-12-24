import { defineEventHandler, readBody } from 'nuxt/server'
import { z } from 'zod'
import {
  readSpikeProviderKey,
  requireSpikeSession,
  throwSpikeProviderError,
} from '~~/server/utils/voice-spike/access'

const bodySchema = z.object({
  provider: z.enum(['google', 'openai']),
  model: z.string().regex(/^[\w.-]*tts[\w.-]*$/).max(60),
  voice: z.string().regex(/^\w{1,30}$/),
  text: z.string().min(1).max(600),
})

/** Makes the test phrases of the scripted caller (24 kHz mono PCM). */
export default defineEventHandler(async (event) => {
  const userId = await requireSpikeSession(event)
  const body = bodySchema.parse(await readBody(event))
  const apiKey = await readSpikeProviderKey(userId, body.provider)

  if (body.provider === 'openai') {
    const response = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: body.model,
        voice: body.voice,
        input: body.text,
        response_format: 'pcm',
      }),
    })

    if (!response.ok) {
      return await throwSpikeProviderError('openai speech', response)
    }

    return new Response(response.body, {
      headers: { 'Content-Type': 'application/octet-stream' },
    })
  }

  const response = await fetch(
    'https://generativelanguage.googleapis.com/v1beta/models/'
    + `${body.model}:generateContent`,
    {
      method: 'POST',
      headers: {
        'x-goog-api-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: body.text }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: body.voice },
            },
          },
        },
      }),
    },
  )

  if (!response.ok) {
    return await throwSpikeProviderError('google speech', response)
  }

  return await response.json()
})
