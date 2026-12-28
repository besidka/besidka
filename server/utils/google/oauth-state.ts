import type { KVNamespace } from '@cloudflare/workers-types'
import type { GoogleConnectionMode } from '#shared/utils/organization-google'
import { isOrganizationGoogleMode } from '#shared/utils/organization-google'
import { isWellFormedOAuthState } from '~~/server/utils/connectors/oauth-state'

export const GOOGLE_OAUTH_STATE_KEY_PREFIX = 'google:oauth:'
export const GOOGLE_OAUTH_STATE_TTL_SECONDS = 600

export interface GoogleOAuthState {
  purpose?: 'connect'
  userId: number
  clientMode: GoogleConnectionMode
  codeVerifier: string
  redirectUri: string
  returnTo: string
  forcedConsent: boolean
  createdAt: number
  requestedScopes?: string[]
}

/**
 * A pending redirect Picker run (BES-495). It reuses Besidka's callback and
 * the same single-use state store, but never connects anything: it holds
 * the connection it was started for (its row id and Google subject, plus
 * the email for the account check) and the checked return path.
 */
export interface GoogleDrivePickOAuthState {
  purpose: 'drive-pick'
  userId: number
  clientMode: 'besidka'
  codeVerifier: string
  redirectUri: string
  returnTo: string
  connectionId: string
  googleSubject: string | null
  googleEmail: string | null
  createdAt: number
}

export type StoredGoogleOAuthState
  = | GoogleOAuthState
    | GoogleDrivePickOAuthState

function stateKey(state: string): string {
  return `${GOOGLE_OAUTH_STATE_KEY_PREFIX}${state}`
}

/**
 * Stores a pending Google connection under `google:oauth:<state>` for ten
 * minutes, encrypted because it holds the PKCE verifier.
 */
export async function saveGoogleOAuthState(
  kv: KVNamespace,
  state: string,
  value: StoredGoogleOAuthState,
): Promise<void> {
  await kv.put(
    stateKey(state),
    await useEncryptText(JSON.stringify(value)),
    { expirationTtl: GOOGLE_OAUTH_STATE_TTL_SECONDS },
  )
}

function isGoogleOAuthState(value: unknown): value is GoogleOAuthState {
  if (!value || typeof value !== 'object') {
    return false
  }

  const candidate = value as Record<string, unknown>

  return (candidate.purpose === undefined || candidate.purpose === 'connect')
    && typeof candidate.userId === 'number'
    && (
      candidate.clientMode === 'besidka'
      || candidate.clientMode === 'byo'
      || isOrganizationGoogleMode(candidate.clientMode)
    )
    && typeof candidate.codeVerifier === 'string'
    && typeof candidate.redirectUri === 'string'
    && typeof candidate.returnTo === 'string'
    && typeof candidate.forcedConsent === 'boolean'
    && typeof candidate.createdAt === 'number'
    && isOptionalScopeList(candidate.requestedScopes)
}

function isNullableString(value: unknown): boolean {
  return value === null || typeof value === 'string'
}

function isGoogleDrivePickOAuthState(
  value: unknown,
): value is GoogleDrivePickOAuthState {
  if (!value || typeof value !== 'object') {
    return false
  }

  const candidate = value as Record<string, unknown>

  return candidate.purpose === 'drive-pick'
    && typeof candidate.userId === 'number'
    && candidate.clientMode === 'besidka'
    && typeof candidate.codeVerifier === 'string'
    && typeof candidate.redirectUri === 'string'
    && typeof candidate.returnTo === 'string'
    && typeof candidate.connectionId === 'string'
    && isNullableString(candidate.googleSubject)
    && isNullableString(candidate.googleEmail)
    && typeof candidate.createdAt === 'number'
}

export function isDrivePickState(
  value: StoredGoogleOAuthState,
): value is GoogleDrivePickOAuthState {
  return value.purpose === 'drive-pick'
}

function isOptionalScopeList(value: unknown): boolean {
  if (value === undefined) {
    return true
  }

  return Array.isArray(value) && value.every((scope) => {
    return typeof scope === 'string'
  })
}

/**
 * Reads and deletes a pending connection. The delete comes before the value
 * is used, so a replayed callback finds nothing; KV has no atomic
 * read-and-delete, so Google's single-use code is the backstop for two
 * callbacks racing in different locations. An entry older than the TTL is
 * refused even if KV still returns it. The caller checks the user. A
 * stored value is either a connection (`purpose` missing, as in states
 * saved before BES-495, or `connect`) or a redirect Picker run
 * (`drive-pick`); any other purpose is refused.
 */
export async function consumeGoogleOAuthState(
  kv: KVNamespace,
  state: string,
  now: number = Date.now(),
): Promise<StoredGoogleOAuthState | null> {
  if (!isWellFormedOAuthState(state)) {
    return null
  }

  const key = stateKey(state)
  const stored = await kv.get(key)

  if (!stored) {
    return null
  }

  await kv.delete(key)

  let value: unknown

  try {
    value = JSON.parse(await useDecryptText(stored))
  } catch {
    return null
  }

  if (!isGoogleOAuthState(value) && !isGoogleDrivePickOAuthState(value)) {
    return null
  }

  const ageMs = now - value.createdAt

  if (
    !Number.isFinite(ageMs)
    || ageMs < 0
    || ageMs > GOOGLE_OAUTH_STATE_TTL_SECONDS * 1000
  ) {
    return null
  }

  return value
}
