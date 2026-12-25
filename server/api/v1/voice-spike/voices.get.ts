import { defineEventHandler, getQuery } from 'nuxt/server'
import {
  readSpikeJson,
  readSpikeKey,
  requireSpikeSession,
} from '~~/server/utils/voice-spike/access'

/** The voice lists of Google and xAI, which state a gender per voice. */
export default defineEventHandler(async (event) => {
  const userId = await requireSpikeSession(event)
  const { provider, ...query } = getQuery(event)

  if (provider === 'xai') {
    const apiKey = await readSpikeKey(userId, 'xai')

    return await readSpikeJson('xai voices', await fetch(
      'https://api.grok.com/v1/tts/voices',
      { headers: { Authorization: `Bearer ${apiKey}` } },
    ))
  }

  const apiKey = await readSpikeKey(userId, 'google')
  const url = new URL('https://generativelanguage.googleapis.com/v1beta/voices')

  for (const [name, value] of Object.entries(query)) {
    url.searchParams.set(name, String(value))
  }

  return await readSpikeJson('google voices', await fetch(url, {
    headers: { 'x-goog-api-key': apiKey },
  }))
})
