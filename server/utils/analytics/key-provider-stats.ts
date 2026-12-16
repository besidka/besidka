import { count, countDistinct, ne } from 'drizzle-orm'
import { resolveProviderMetaByKeyProviderId } from '#shared/utils/provider-meta'
import * as schema from '~~/server/db/schema'

const EXCLUDED_KEY_PROVIDER = 'google-oauth-client'

export interface KeyProviderCount {
  provider: string
  keys: number
}

export interface SavedKeysByProvider {
  providers: KeyProviderCount[]
  users: number
}

/**
 * Counts saved keys per provider in D1 for the hourly Axiom snapshot
 * (BES-634). Provider ids match `attributes.keys.provider` (the
 * `providerMeta` id, so `vercel-gateway` is `vercel`); ids without a
 * `providerMeta` entry keep their stored value. The owner's
 * `google-oauth-client` is not a user's provider key and is left out of
 * every count. Zero rows are dropped and the list is sorted by keys, most
 * first.
 */
export async function countSavedKeysByProvider(
  db: ReturnType<typeof useDb>,
): Promise<SavedKeysByProvider> {
  const rows = await db
    .select({ provider: schema.keys.provider, keys: count() })
    .from(schema.keys)
    .where(ne(schema.keys.provider, EXCLUDED_KEY_PROVIDER))
    .groupBy(schema.keys.provider)
  const [usersRow] = await db
    .select({ users: countDistinct(schema.keys.userId) })
    .from(schema.keys)
    .where(ne(schema.keys.provider, EXCLUDED_KEY_PROVIDER))
  const totals = new Map<string, number>()

  for (const row of rows) {
    const provider = resolveProviderMetaByKeyProviderId(row.provider)?.id
      ?? row.provider

    totals.set(provider, (totals.get(provider) ?? 0) + Number(row.keys))
  }

  const providers = [...totals]
    .map(([provider, keys]) => {
      return { provider, keys }
    })
    .filter(row => row.keys > 0)
    .sort((left, right) => {
      return right.keys - left.keys
        || left.provider.localeCompare(right.provider)
    })

  return { providers, users: Number(usersRow?.users ?? 0) }
}
