import { createError } from 'evlog'
import { GOOGLE_BYO_KEY_PROVIDER } from '#shared/utils/google-byo'
import type * as schema from '~~/server/db/schema'

/**
 * The only place that decides which saved key a request uses, and the only
 * one that decrypts a row of the `keys` table (BES-758). See
 * `docs/providers/keys.md`. `tests/unit/server/utils/keys/boundary.spec.ts`
 * fails when another file reads the table without being listed there.
 */

type DbClient = ReturnType<typeof useDb>

export type KeyProviderId = typeof schema.keys.$inferSelect['provider']

/**
 * The Google OAuth client of a user shares the table, but it is not a key
 * that a feature may pick: only `resolveGoogleOAuthClient` reads it.
 */
export type UsableKeyProviderId
  = Exclude<KeyProviderId, typeof GOOGLE_BYO_KEY_PROVIDER>

/** What a key opens. A `gateway` key never stands in for a `model` key. */
export type KeyKind = 'model' | 'gateway' | 'search' | 'checks'

/** Where the request runs: the space of the chat or of the request. */
export type KeySpace
  = | { type: 'personal' }
    | { type: 'organization', organizationId: number }

export interface KeyScope {
  userId: number
  space: KeySpace
}

/** Who saved the key and pays for its use. */
export interface KeyOwner {
  type: 'user'
  id: number
}

/**
 * A key that the request may use. It holds no plain value, so a log or a
 * cache that takes the whole object cannot leak it: `decrypt` gives the value
 * to the one call that needs it.
 */
export interface ResolvedKey {
  provider: UsableKeyProviderId
  kind: KeyKind
  owner: KeyOwner
  decrypt: () => Promise<string>
}

export interface ResolveKeyInput {
  scope: KeyScope
  provider: UsableKeyProviderId
  db?: DbClient
}

const KEY_KINDS: Record<UsableKeyProviderId, KeyKind> = {
  'openai': 'model',
  'anthropic': 'model',
  'google': 'model',
  'xai': 'model',
  'deepseek': 'model',
  'moonshotai': 'model',
  'qwen': 'model',
  'vercel-gateway': 'gateway',
  'cloudflare-gateway': 'gateway',
  'openrouter': 'gateway',
  'brave': 'search',
  'exa': 'search',
  'typesafe': 'checks',
}

/** The keys that the user saved in their own profile. */
export function personalKeyScope(userId: number | string): KeyScope {
  return {
    userId: typeof userId === 'number' ? userId : Number.parseInt(userId, 10),
    space: { type: 'personal' },
  }
}

/**
 * The keys of the space that a row belongs to: `organizationId` of the chat,
 * the project, the call or the job that the request works on (BES-761).
 */
export function spaceKeyScope(
  userId: number | string,
  organizationId: number | null,
): KeyScope {
  const scope = personalKeyScope(userId)

  return organizationId === null
    ? scope
    : { ...scope, space: { type: 'organization', organizationId } }
}

/**
 * Who owns the keys of this space, or `null` when the space has none. An
 * organization has no keys of its own until BES-762, and the personal keys
 * of its members never work there. A space that the code does not know fails,
 * so no key of another space is used.
 */
function resolveKeyOwner(scope: KeyScope): KeyOwner | null {
  if (scope.space.type === 'personal') {
    return { type: 'user', id: scope.userId }
  }

  if (scope.space.type === 'organization') {
    return null
  }

  throw createError({
    message: 'This space has no keys.',
    status: 500,
    why: 'The key resolver does not know this type of space.',
  })
}

/**
 * The key that this request uses for the provider, or `null` when none is
 * saved. It answers for exactly the provider that was asked for: a missing
 * model key is never replaced with a gateway key, or the other way round.
 */
export async function resolveKey(
  input: ResolveKeyInput,
): Promise<ResolvedKey | null> {
  const { db = useDb(), provider, scope } = input
  const kind = Object.hasOwn(KEY_KINDS, provider) ? KEY_KINDS[provider] : null

  if (!kind) {
    return null
  }

  const owner = resolveKeyOwner(scope)

  if (!owner) {
    return null
  }

  const row = await db.query.keys.findFirst({
    where: { userId: owner.id, provider },
    columns: { apiKey: true },
  })

  if (!row?.apiKey) {
    return null
  }

  const encrypted = row.apiKey

  return {
    provider,
    kind,
    owner,
    decrypt: () => useDecryptText(encrypted),
  }
}

/** The plain key for a caller that uses it at once, or `null`. */
export async function readApiKey(
  input: ResolveKeyInput,
): Promise<string | null> {
  const key = await resolveKey(input)

  return key ? await key.decrypt() : null
}

/**
 * The providers that the request has a key for. It reads no key value.
 * `providers` narrows the read to these ones.
 */
export async function listKeyProviders(input: {
  scope: KeyScope
  providers?: UsableKeyProviderId[]
  db?: DbClient
}): Promise<Set<string>> {
  const { db = useDb(), providers, scope } = input
  const owner = resolveKeyOwner(scope)

  if (!owner) {
    return new Set()
  }

  const rows = await db.query.keys.findMany({
    where: {
      userId: owner.id,
      ...(providers ? { provider: { in: providers } } : {}),
    },
    columns: { provider: true },
  })

  return new Set(rows.map(row => row.provider))
}

/**
 * Whether the Gemini key that the request uses is confirmed to be on a
 * project with billing. The fact belongs to the key, so it is read from the
 * same row that `resolveKey` picks.
 */
export async function isGeminiKeyPaidTier(input: {
  scope: KeyScope
  db?: DbClient
}): Promise<boolean> {
  const { db = useDb(), scope } = input
  const owner = resolveKeyOwner(scope)

  if (!owner) {
    return false
  }

  const row = await db.query.keys.findFirst({
    where: { userId: owner.id, provider: 'google' },
    columns: { paidTierConfirmedAt: true },
  })

  return !!row?.paidTierConfirmedAt
}

/**
 * The user's own Google OAuth client, as stored. It always belongs to the
 * user, never to a space. Only `server/utils/google/byo-client.ts` may call
 * it.
 */
export async function resolveGoogleOAuthClient(input: {
  userId: number
  db: DbClient
}): Promise<Pick<ResolvedKey, 'decrypt'> | null> {
  const row = await input.db.query.keys.findFirst({
    where: { userId: input.userId, provider: GOOGLE_BYO_KEY_PROVIDER },
    columns: { apiKey: true },
  })

  if (!row?.apiKey) {
    return null
  }

  const encrypted = row.apiKey

  return { decrypt: () => useDecryptText(encrypted) }
}
