import { createError } from 'evlog'
import type { RequestEvent } from 'nuxt/server'
import { VOICE_CHAT_FEATURE_KEY } from '#shared/utils/voice-chat'
import { requireFeature } from '~~/server/utils/features/guards'
import { resolveRequestOrigin } from '~~/server/utils/request-public-origin'

/**
 * BES-703 research, never merged. The routes exist only on a pull request
 * preview: anywhere else they answer 404. Only a session with the internal
 * voice chat flag may call them, and they hand out short-lived tokens of the
 * caller's own keys.
 */
const SPIKE_HOST = /^pr-\d+-besidka\.chernenko\.workers\.dev$/

export async function requireSpikeSession(
  event: RequestEvent,
): Promise<number> {
  const { hostname } = new URL(resolveRequestOrigin(event))

  if (!SPIKE_HOST.test(hostname)) {
    throw createError({ message: 'Not found', status: 404 })
  }

  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  await requireFeature(event, VOICE_CHAT_FEATURE_KEY)

  event.res.headers.set('Cache-Control', 'private, no-store')

  return parseInt(session.user.id)
}

export async function readSpikeKey(
  userId: number,
  provider: 'google' | 'xai' | 'vercel',
): Promise<string> {
  const query = useDb().query.keys
  const reads = {
    google: () => query.findFirst({
      where: { userId, provider: 'google' },
      columns: { apiKey: true },
    }),
    xai: () => query.findFirst({
      where: { userId, provider: 'xai' },
      columns: { apiKey: true },
    }),
    vercel: () => query.findFirst({
      where: { userId, provider: 'vercel-gateway' },
      columns: { apiKey: true },
    }),
  }
  const row = await reads[provider]()

  if (!row?.apiKey) {
    throw createError({ message: `No ${provider} key`, status: 422 })
  }

  return await useDecryptText(row.apiKey)
}

export async function readSpikeJson(step: string, response: Response) {
  if (!response.ok) {
    throw createError({
      message: `${step}: ${response.status}`,
      status: 502,
      why: (await response.text()).slice(0, 600),
    })
  }

  return await response.json() as Record<string, unknown>
}
