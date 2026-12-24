import type { KVNamespace } from '@cloudflare/workers-types'
import type { BetterAuthOptions } from 'better-auth'

interface AuthCounterValue {
  count: number
  expiresAt: number
}

type SecondaryStorage = NonNullable<BetterAuthOptions['secondaryStorage']>

const KV_MINIMUM_TTL_SECONDS = 60

/**
 * The KV key for a Better Auth key. Better Auth puts session tokens and
 * verification identifiers into the key itself, and Workers traces record the
 * key of every KV operation, so only the SHA-256 may stand there.
 */
export async function hashAuthStorageKey(
  keyPrefix: string,
  key: string,
): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(key),
  )

  return `${keyPrefix}:sha256:${Buffer.from(digest).toString('base64url')}`
}

/**
 * Keys written before BES-676 hold the plain Better Auth key. `get`,
 * `getAndDelete` and `delete` also look there, so nobody is signed out and no
 * emailed link breaks. The longest-lived ones, "Trust this device" records,
 * expire after 30 days; after that the plain key can go.
 *
 * KV has no atomic primitives, so `getAndDelete` and `increment` are
 * read-then-write approximations. Better Auth only calls `increment` for
 * `rateLimit.storage: 'secondary-storage'`, which this app does not use.
 */
export function createAuthSecondaryStorage(
  kv: KVNamespace,
  keyPrefix: string,
): SecondaryStorage {
  function storageKey(key: string): Promise<string> {
    return hashAuthStorageKey(keyPrefix, key)
  }

  function plainStorageKey(key: string): string {
    return `${keyPrefix}:${key}`
  }

  function parseCounter(raw: string | null): AuthCounterValue | null {
    if (!raw) {
      return null
    }

    try {
      return JSON.parse(raw)
    } catch {
      return null
    }
  }

  async function get(key: string): Promise<string | null> {
    return await kv.get(await storageKey(key))
      ?? await kv.get(plainStorageKey(key))
  }

  async function remove(key: string): Promise<void> {
    await kv.delete(await storageKey(key))
    await kv.delete(plainStorageKey(key))
  }

  async function getAndDelete(key: string): Promise<string | null> {
    const value = await get(key)

    if (value === null) {
      return null
    }

    await remove(key)

    return value
  }

  async function increment(key: string, ttl: number): Promise<number> {
    const now = Date.now()
    const existing = parseCounter(await get(key))
    const isActive = existing !== null && existing.expiresAt > now
    const counter: AuthCounterValue = isActive
      ? { count: existing.count + 1, expiresAt: existing.expiresAt }
      : { count: 1, expiresAt: now + ttl * 1000 }
    const remainingSeconds = Math.ceil((counter.expiresAt - now) / 1000)

    await kv.put(await storageKey(key), JSON.stringify(counter), {
      expirationTtl: Math.max(remainingSeconds, KV_MINIMUM_TTL_SECONDS),
    })

    return counter.count
  }

  return {
    get,
    getAndDelete,
    increment,
    set: async (key, value, ttl) => {
      await kv.put(
        await storageKey(key),
        value,
        ttl
          ? { expirationTtl: Math.max(ttl, KV_MINIMUM_TTL_SECONDS) }
          : undefined,
      )
    },
    delete: remove,
  }
}
