import type { KVNamespace } from '@cloudflare/workers-types'
import { createError } from 'evlog'
import {
  GOOGLE_DRIVE_PICK_MAX,
  isDriveFileId,
} from '#shared/utils/google-drive'
import { isGoogleDrivePickId } from '#shared/utils/google-drive-pick'
import type { GoogleDrivePickOutcome } from '#shared/utils/google-drive-pick'
import { getGoogleDriveSettingsPath } from '#shared/utils/google-connectors'
import { GOOGLE_SCOPES, hasScopes } from '#shared/utils/google-scopes'
import {
  createOAuthState,
  createPkcePair,
} from '~~/server/utils/connectors/oauth-client'
import type { LoggerLike } from '~~/server/utils/files/logger'
import {
  buildGoogleRedirectUri,
  resolveGoogleClient,
} from '~~/server/utils/google/client'
import type { GoogleOAuthClient } from '~~/server/utils/google/client'
import { googleFetchJson } from '~~/server/utils/google/http'
import type { GoogleFetchOptions } from '~~/server/utils/google/http'
import {
  exchangeGoogleCode,
  GOOGLE_AUTHORIZATION_ENDPOINT,
} from '~~/server/utils/google/oauth'
import { saveGoogleOAuthState } from '~~/server/utils/google/oauth-state'
import type { GoogleDrivePickOAuthState } from '~~/server/utils/google/oauth-state'
import {
  GOOGLE_PICKER_NOT_CONNECTED_CODE,
  GOOGLE_PICKER_REAUTHORIZE_CODE,
} from '~~/server/utils/google/picker-token'
import { readGoogleConnectionTokenState } from '~~/server/utils/google/tokens'

type DbClient = ReturnType<typeof useDb>

export const GOOGLE_DRIVE_PICK_KEY_PREFIX = 'google:drive-pick:'
export const GOOGLE_DRIVE_PICK_TTL_SECONDS = 600
export const GOOGLE_TOKENINFO_ENDPOINT
  = 'https://oauth2.googleapis.com/tokeninfo'
export const GOOGLE_DRIVE_ABOUT_ENDPOINT
  = 'https://www.googleapis.com/drive/v3/about?fields=user(permissionId,emailAddress)'

const PICKED_FILE_IDS_MAX_LENGTH = 4096

export interface StoredGoogleDrivePick {
  userId: number
  fileIds: string[]
  createdAt: number
}

type AccountOutcome = 'match' | 'mismatch' | 'unavailable'

export interface AccountCheck {
  outcome: AccountOutcome
  via: 'tokeninfo' | 'about'
}

export type GoogleDrivePickCallbackResult
  = | {
    kind: 'picked'
    pickId: string
    count: number
    accountCheck: AccountCheck['via']
  }
  | {
    kind: GoogleDrivePickOutcome
    reason: string
    accountCheck?: AccountCheck['via']
  }

function pickKey(pickId: string): string {
  return `${GOOGLE_DRIVE_PICK_KEY_PREFIX}${pickId}`
}

function logPick(logger: LoggerLike, values: Record<string, unknown>) {
  logger.set({ attributes: { googleDrivePick: values } })
}

function notConnected(isConnectorsActive: boolean) {
  return createError({
    message: 'Google Drive is not connected',
    status: 404,
    code: GOOGLE_PICKER_NOT_CONNECTED_CODE,
    why: 'There is no Google Drive connection for this account',
    fix: 'Connect Google Drive in your Besidka settings',
    link: getGoogleDriveSettingsPath(isConnectorsActive),
  })
}

function reauthorize(isConnectorsActive: boolean) {
  return createError({
    message: 'Reconnect Google Drive',
    status: 409,
    code: GOOGLE_PICKER_REAUTHORIZE_CODE,
    why: 'The Google Drive connection is not active or lacks file access',
    fix: 'Reconnect Google Drive in your Besidka settings',
    link: getGoogleDriveSettingsPath(isConnectorsActive),
  })
}

/**
 * The authorization URL that opens Google's full-page Picker
 * (`trigger_onepick=true`, which needs `prompt=consent`). It asks for
 * `drive.file` only, online access (no refresh token) and no earlier
 * grants, so the code it returns can never widen or replace the stored
 * connection. `login_hint` is the stored Google subject, never the email,
 * like every reconnect.
 */
export function buildGoogleDrivePickUrl(input: {
  client: Pick<GoogleOAuthClient, 'clientId'>
  redirectUri: string
  state: string
  codeChallenge: string
  loginHint: string | null
  allowMultiple: boolean
  fileIds: readonly string[]
}): string {
  const url = new URL(GOOGLE_AUTHORIZATION_ENDPOINT)

  url.searchParams.set('client_id', input.client.clientId)
  url.searchParams.set('redirect_uri', input.redirectUri)
  url.searchParams.set('response_type', 'code')
  url.searchParams.set('scope', GOOGLE_SCOPES.driveFile)
  url.searchParams.set('access_type', 'online')
  url.searchParams.set('prompt', 'consent')
  url.searchParams.set('trigger_onepick', 'true')
  url.searchParams.set('state', input.state)
  url.searchParams.set('code_challenge', input.codeChallenge)
  url.searchParams.set('code_challenge_method', 'S256')

  if (input.loginHint) {
    url.searchParams.set('login_hint', input.loginHint)
  }

  if (input.allowMultiple) {
    url.searchParams.set('allow_multiple', 'true')
  }

  if (input.fileIds.length > 0) {
    url.searchParams.set('file_ids', input.fileIds.join(','))
  }

  return url.toString()
}

/**
 * Starts a redirect Picker run for the user's active Besidka Drive
 * connection: stores a single-use `drive-pick` state (KV, ten minutes,
 * encrypted, with the PKCE verifier, the connection's id, subject and
 * email, and the checked return path) and returns Google's URL. The
 * redirect URI is the registered callback built from the request origin,
 * exactly like the connect flow. Refuses (404, 409) before anything is
 * stored when there is no active connection with `drive.file`.
 */
export async function startGoogleDrivePick(input: {
  db: DbClient
  kv: KVNamespace
  userId: number
  origin: string
  returnTo: string
  maxItems: number
  fileIds: readonly string[]
  logger: LoggerLike
  isConnectorsActive?: boolean
  now?: number
}): Promise<{ url: string }> {
  const isConnectorsActive = input.isConnectorsActive ?? false
  const connection = await readGoogleConnectionTokenState(
    input.db,
    input.userId,
    'besidka',
  )

  if (!connection || connection.status === 'revoked') {
    throw notConnected(isConnectorsActive)
  }

  if (
    connection.status !== 'active'
    || !hasScopes(connection.grantedScopes, [GOOGLE_SCOPES.driveFile])
  ) {
    throw reauthorize(isConnectorsActive)
  }

  const client = await resolveGoogleClient('besidka')
  const redirectUri = buildGoogleRedirectUri(input.origin, 'besidka')
  const state = createOAuthState()
  const pkce = await createPkcePair()
  const fileIds = [...new Set(input.fileIds.filter(isDriveFileId))]
    .slice(0, GOOGLE_DRIVE_PICK_MAX)
  const pickState: GoogleDrivePickOAuthState = {
    purpose: 'drive-pick',
    userId: input.userId,
    clientMode: 'besidka',
    codeVerifier: pkce.verifier,
    redirectUri,
    returnTo: input.returnTo,
    connectionId: connection.id,
    googleSubject: connection.googleSubject,
    googleEmail: connection.googleEmail,
    createdAt: input.now ?? Date.now(),
  }

  await saveGoogleOAuthState(input.kv, state, pickState)

  logPick(input.logger, {
    step: 'start',
    outcome: 'started',
    count: fileIds.length,
  })

  return {
    url: buildGoogleDrivePickUrl({
      client,
      redirectUri,
      state,
      codeChallenge: pkce.challenge,
      loginHint: connection.googleSubject,
      allowMultiple: input.maxItems > 1,
      fileIds,
    }),
  }
}

function readString(
  body: Record<string, unknown> | null,
  key: string,
): string | null {
  const value = body?.[key]

  return typeof value === 'string' && value.length > 0 ? value : null
}

function readNestedString(
  body: Record<string, unknown> | null,
  parent: string,
  key: string,
): string | null {
  const nested = body?.[parent]

  if (!nested || typeof nested !== 'object' || Array.isArray(nested)) {
    return null
  }

  return readString(nested as Record<string, unknown>, key)
}

async function checkWithTokenInfo(
  accessToken: string,
  clientId: string,
  expectedSubject: string | null,
  fetchOptions?: GoogleFetchOptions,
): Promise<AccountOutcome | null> {
  let response: Awaited<ReturnType<typeof googleFetchJson>>

  try {
    response = await googleFetchJson(
      GOOGLE_TOKENINFO_ENDPOINT,
      { method: 'POST', form: { access_token: accessToken } },
      fetchOptions,
    )
  } catch {
    return null
  }

  if (!response.ok || !response.body) {
    return null
  }

  const audience = readString(response.body, 'aud')
    ?? readString(response.body, 'azp')

  if (audience && audience !== clientId) {
    return 'mismatch'
  }

  const subject = readString(response.body, 'sub')

  if (!subject || !expectedSubject) {
    return null
  }

  return subject === expectedSubject ? 'match' : 'mismatch'
}

async function checkWithDriveAbout(
  accessToken: string,
  expectedEmail: string | null,
  fetchOptions?: GoogleFetchOptions,
): Promise<AccountOutcome> {
  const response = await googleFetchJson(
    GOOGLE_DRIVE_ABOUT_ENDPOINT,
    {
      method: 'GET',
      headers: { authorization: `Bearer ${accessToken}` },
    },
    fetchOptions,
  )

  if (!response.ok || !response.body) {
    return 'unavailable'
  }

  const email = readNestedString(response.body, 'user', 'emailAddress')

  if (!email || !expectedEmail) {
    return 'mismatch'
  }

  return email.toLowerCase() === expectedEmail.toLowerCase()
    ? 'match'
    : 'mismatch'
}

/**
 * Whether the account that picked is the account of the stored connection.
 * First Google's `tokeninfo` (the token in a POST form body, never in the
 * URL): a foreign audience is a mismatch, and a `sub` is compared with the
 * stored subject. When `tokeninfo` gives no comparable subject (a
 * `drive.file`-only token carries no identity scope), Drive's `about.get`
 * email is compared with the stored email, ignoring case. Fails closed:
 * nothing comparable is a mismatch; only a failed request is `unavailable`.
 * `via` names the request that decided, for the log.
 */
export async function checkGoogleDrivePickAccount(input: {
  accessToken: string
  clientId: string
  googleSubject: string | null
  googleEmail: string | null
  fetchOptions?: GoogleFetchOptions
}): Promise<AccountCheck> {
  const fromTokenInfo = await checkWithTokenInfo(
    input.accessToken,
    input.clientId,
    input.googleSubject,
    input.fetchOptions,
  )

  if (fromTokenInfo) {
    return { outcome: fromTokenInfo, via: 'tokeninfo' }
  }

  try {
    return {
      outcome: await checkWithDriveAbout(
        input.accessToken,
        input.googleEmail,
        input.fetchOptions,
      ),
      via: 'about',
    }
  } catch {
    return { outcome: 'unavailable', via: 'about' }
  }
}

/**
 * The file ids Google's redirect named: comma-separated, each checked with
 * the Drive id pattern, duplicates dropped, at most five kept. Anything
 * else is dropped silently.
 */
export function parsePickedFileIds(value: unknown): string[] {
  if (typeof value !== 'string' || value.length > PICKED_FILE_IDS_MAX_LENGTH) {
    return []
  }

  const ids = value.split(',').map(id => id.trim()).filter(isDriveFileId)

  return [...new Set(ids)].slice(0, GOOGLE_DRIVE_PICK_MAX)
}

/**
 * Finishes a redirect Picker run after the callback checked the state's
 * user and mode. It never creates, updates or replaces the stored
 * connection, its tokens or its scopes, and it revokes nothing (a revoke
 * would end the whole grant of Besidka's client for the user). An `error`
 * from Google is a cancel. The stored connection must still be the active
 * one the run started for. The code is exchanged with the PKCE verifier
 * for an access token that is only used for the account check and then
 * dropped. Picked ids are stored under a fresh single-use pick id for ten
 * minutes, bound to the user.
 */
export async function completeGoogleDrivePick(input: {
  db: DbClient
  kv: KVNamespace
  oauthState: GoogleDrivePickOAuthState
  query: { code: string | null, error: string | null, pickedFileIds: unknown }
  logger: LoggerLike
  fetchOptions?: GoogleFetchOptions
  now?: number
}): Promise<GoogleDrivePickCallbackResult> {
  const { oauthState, query } = input

  if (query.error) {
    return { kind: 'canceled', reason: 'google-error' }
  }

  if (!query.code) {
    return { kind: 'error', reason: 'code-missing' }
  }

  const connection = await readGoogleConnectionTokenState(
    input.db,
    oauthState.userId,
    'besidka',
  )

  if (
    !connection
    || connection.status !== 'active'
    || connection.id !== oauthState.connectionId
    || connection.googleSubject !== oauthState.googleSubject
  ) {
    return { kind: 'error', reason: 'connection-changed' }
  }

  const client = await resolveGoogleClient('besidka')
  const exchange = await exchangeGoogleCode({
    client,
    code: query.code,
    codeVerifier: oauthState.codeVerifier,
    redirectUri: oauthState.redirectUri,
    now: input.now,
  }, input.fetchOptions)

  if (!exchange.ok) {
    return { kind: 'error', reason: 'exchange-failed' }
  }

  const account = await checkGoogleDrivePickAccount({
    accessToken: exchange.tokens.accessToken,
    clientId: client.clientId,
    googleSubject: connection.googleSubject,
    googleEmail: connection.googleEmail,
    fetchOptions: input.fetchOptions,
  })

  if (account.outcome === 'unavailable') {
    return {
      kind: 'error',
      reason: 'account-check-failed',
      accountCheck: account.via,
    }
  }

  if (account.outcome === 'mismatch') {
    return {
      kind: 'other-account',
      reason: 'other-account',
      accountCheck: account.via,
    }
  }

  const fileIds = parsePickedFileIds(query.pickedFileIds)

  if (fileIds.length === 0) {
    return {
      kind: 'canceled',
      reason: 'nothing-picked',
      accountCheck: account.via,
    }
  }

  const pickId = createOAuthState()
  const stored: StoredGoogleDrivePick = {
    userId: oauthState.userId,
    fileIds,
    createdAt: input.now ?? Date.now(),
  }

  await input.kv.put(pickKey(pickId), JSON.stringify(stored), {
    expirationTtl: GOOGLE_DRIVE_PICK_TTL_SECONDS,
  })

  return {
    kind: 'picked',
    pickId,
    count: fileIds.length,
    accountCheck: account.via,
  }
}

function isStoredGoogleDrivePick(
  value: unknown,
): value is StoredGoogleDrivePick {
  if (!value || typeof value !== 'object') {
    return false
  }

  const candidate = value as Record<string, unknown>

  return typeof candidate.userId === 'number'
    && typeof candidate.createdAt === 'number'
    && Array.isArray(candidate.fileIds)
    && candidate.fileIds.length > 0
    && candidate.fileIds.length <= GOOGLE_DRIVE_PICK_MAX
    && candidate.fileIds.every(isDriveFileId)
}

/**
 * Reads a stored pick once. Another user's pick is refused before it is
 * deleted, so a guessed id cannot burn someone else's pick; the owner's
 * read deletes it before the ids are used. An entry older than ten minutes
 * is refused even if KV still returns it.
 */
export async function consumeGoogleDrivePick(
  kv: KVNamespace,
  pickId: string,
  userId: number,
  now: number = Date.now(),
): Promise<string[] | null> {
  if (!isGoogleDrivePickId(pickId)) {
    return null
  }

  const key = pickKey(pickId)
  const raw = await kv.get(key)

  if (!raw) {
    return null
  }

  let value: unknown

  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }

  if (!isStoredGoogleDrivePick(value) || value.userId !== userId) {
    return null
  }

  await kv.delete(key)

  const ageMs = now - value.createdAt

  if (
    !Number.isFinite(ageMs)
    || ageMs < 0
    || ageMs > GOOGLE_DRIVE_PICK_TTL_SECONDS * 1000
  ) {
    return null
  }

  return value.fileIds
}
