import { defineEventHandler, getQuery } from 'nuxt/server'
import {
  readSpikeProviderKey,
  requireSpikeSession,
  throwSpikeProviderError,
} from '~~/server/utils/voice-spike/access'

/** Google's voice list, which states a gender and a language per voice. */
export default defineEventHandler(async (event) => {
  const userId = await requireSpikeSession(event)
  const apiKey = await readSpikeProviderKey(userId, 'google')
  const url = new URL(
    'https://generativelanguage.googleapis.com/v1beta/voices',
  )

  for (const [name, value] of Object.entries(getQuery(event))) {
    url.searchParams.set(name, String(value))
  }

  const response = await fetch(url, { headers: { 'x-goog-api-key': apiKey } })

  if (!response.ok) {
    return await throwSpikeProviderError('google voices', response)
  }

  return await response.json()
})
