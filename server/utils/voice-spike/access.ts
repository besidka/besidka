import { createError } from 'evlog'
import type { RequestEvent } from 'nuxt/server'
import { getRequestHeader } from 'nuxt/server'
import { resolveRequestOrigin } from '~~/server/utils/request-public-origin'

/**
 * BES-701 spike, never merged. The routes exist only on a pull request
 * preview and on localhost: anywhere else they answer 404.
 */
const SPIKE_HOST = /^(?:pr-\d+-besidka\.chernenko\.workers\.dev|localhost|127\.0\.0\.1)$/

export const SPIKE_RUN_ID = /^\d{1,20}-\d{1,4}$/
export const SPIKE_TTL_SECONDS = 2 * 60 * 60

const SPIKE_MAX_CALLS = 24

interface SpikeToken {
  userId: number
  calls: number
}

export function assertSpikeHost(event: RequestEvent): void {
  const { hostname } = new URL(resolveRequestOrigin(event))

  if (!SPIKE_HOST.test(hostname)) {
    throw createError({ message: 'Not found', status: 404 })
  }
}

export async function requireSpikeSession(
  event: RequestEvent,
): Promise<number> {
  assertSpikeHost(event)

  const session = await useUserSession()

  if (!session) {
    return useUnauthorizedError()
  }

  return parseInt(session.user.id)
}

async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(token),
  )

  return Array.from(new Uint8Array(digest), (byte) => {
    return byte.toString(16).padStart(2, '0')
  }).join('')
}

function tokenKey(hash: string): string {
  return `voice-spike:token:${hash}`
}

export async function saveSpikeToken(
  tokenHash: string,
  userId: number,
): Promise<void> {
  await useKV().put(
    tokenKey(tokenHash),
    JSON.stringify({ userId, calls: 0 } satisfies SpikeToken),
    { expirationTtl: SPIKE_TTL_SECONDS },
  )
}

/**
 * A runner in GitHub Actions has no session. It holds a random token that a
 * signed-in user issued for two hours and that works on these routes only.
 */
export async function requireSpikeToken(
  event: RequestEvent,
  options: { countCall?: boolean } = {},
): Promise<number> {
  assertSpikeHost(event)

  const token = getRequestHeader(event, 'authorization')
    ?.match(/^Bearer ([\w-]{40,100})$/)?.[1]

  if (!token) {
    return useUnauthorizedError()
  }

  const key = tokenKey(await hashToken(token))
  const saved = await useKV().get<SpikeToken>(key, 'json')

  if (!saved) {
    return useUnauthorizedError()
  }

  if (options.countCall) {
    if (saved.calls >= SPIKE_MAX_CALLS) {
      throw createError({ message: 'Spike call limit reached', status: 429 })
    }

    await useKV().put(
      key,
      JSON.stringify({ ...saved, calls: saved.calls + 1 }),
      { expirationTtl: SPIKE_TTL_SECONDS },
    )
  }

  return saved.userId
}

export async function readSpikeProviderKey(
  userId: number,
  provider: 'openai' | 'google' | 'anthropic' | 'deepseek',
): Promise<string> {
  const query = useDb().query.keys
  // One fixed provider per read, as the Google token boundary test asks.
  const reads = {
    openai: () => query.findFirst({
      where: { userId, provider: 'openai' },
      columns: { apiKey: true },
    }),
    google: () => query.findFirst({
      where: { userId, provider: 'google' },
      columns: { apiKey: true },
    }),
    anthropic: () => query.findFirst({
      where: { userId, provider: 'anthropic' },
      columns: { apiKey: true },
    }),
    deepseek: () => query.findFirst({
      where: { userId, provider: 'deepseek' },
      columns: { apiKey: true },
    }),
  }
  const row = await reads[provider]()

  if (!row?.apiKey) {
    throw createError({ message: `No ${provider} key`, status: 422 })
  }

  return await useDecryptText(row.apiKey)
}

/**
 * The provider's own status and error text. Fine here, because only the test
 * account calls these routes and the calls hold scripted phrases.
 */
export async function throwSpikeProviderError(
  step: string,
  response: Response,
): Promise<never> {
  const text = (await response.text()).slice(0, 600)

  throw createError({
    message: `${step}: ${response.status}`,
    status: 502,
    why: text,
  })
}
