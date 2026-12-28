import { and, asc, eq, isNull, lt, or } from 'drizzle-orm'
import type { KVNamespace, R2Bucket } from '@cloudflare/workers-types'
import { createError } from 'evlog'
import { GOOGLE_SCOPES, hasScopes } from '#shared/utils/google-scopes'
import type { GoogleConnectionMode } from '#shared/utils/organization-google'
import {
  ORGANIZATION_GOOGLE_REFUSED_CODE,
  isOrganizationGoogleMode,
  readOrganizationIdOfGoogleMode,
} from '#shared/utils/organization-google'
import * as schema from '~~/server/db/schema'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { deleteGoogleDerivedFiles } from '~~/server/utils/google/access-ended'
import { assertGoogleByoAllowed } from '~~/server/utils/google/byo-access'
import { resolveGoogleClient } from '~~/server/utils/google/client'
import type { GoogleOAuthClient } from '~~/server/utils/google/client'
import { GOOGLE_FETCH_TIMEOUT_MS } from '~~/server/utils/google/http'
import type { GoogleFetchOptions } from '~~/server/utils/google/http'
import {
  refreshGoogleAccessToken,
  revokeGoogleToken,
} from '~~/server/utils/google/oauth'
import type {
  GoogleTokenResult,
  GoogleTokenSet,
} from '~~/server/utils/google/oauth'
import {
  acquireGoogleRefreshLock,
  GOOGLE_REFRESH_LOCK_WAIT_ATTEMPTS,
  GOOGLE_REFRESH_LOCK_WAIT_MS,
  isGoogleRefreshLockHeld,
  releaseGoogleRefreshLock,
} from '~~/server/utils/google/refresh-lock'
import { googleConnectionRecordColumns } from '~~/server/utils/google/store'
import {
  clearGoogleAlwaysAllow,
  clearGoogleDriveToolAlwaysAllow,
} from '~~/server/utils/google/tool-permissions'
import type { GoogleConnectionRecord } from '~~/server/utils/google/store'
import {
  assertOrganizationGoogleAccess,
} from '~~/server/utils/organizations/google-access'
import {
  settleOrganizationGoogleClient,
} from '~~/server/utils/organizations/google-client'

type DbClient = ReturnType<typeof useDb>

export const GOOGLE_ACCESS_TOKEN_REFRESH_MARGIN_SECONDS = 120
export const GOOGLE_PURGE_REVOKE_DEADLINE_MS = 10_000
const GOOGLE_END_ATTEMPTS = 3

export interface GoogleTokenDependencies {
  db: DbClient
  kv: KVNamespace
  logger?: LoggerLike
  storage?: Pick<R2Bucket, 'delete'>
  fetchOptions?: GoogleFetchOptions
  now?: () => number
  wait?: (milliseconds: number) => Promise<void>
}

export interface GoogleAccessTokenRequest {
  userId: number
  clientMode: GoogleConnectionMode
  /**
   * The catalog name of the tool that wants the token. A connection of an
   * organization gives none without it, because its owners and admins turn
   * single tools off.
   */
  toolName?: string
  requiredScopes?: readonly string[]
  requiredFeatureFlags?: readonly string[]
  expectedGoogleSubject?: string
}

/**
 * Which token a Google call asks for, without the user: the client mode and
 * the scopes it must hold (all of them), plus any extra feature flags the
 * own client's gate checks, and the Google account (`googleSubject`) the
 * caller resolved the connection on, when it is bound to one.
 */
export type GoogleTokenSpec = Omit<GoogleAccessTokenRequest, 'userId'>

export const GOOGLE_DRIVE_PICKED_TOKEN: GoogleTokenSpec = {
  clientMode: 'besidka',
  requiredScopes: [GOOGLE_SCOPES.driveFile],
}

export type GoogleAccessTokenResult
  = | { status: 'ok', accessToken: string, expiresAt: Date | null }
    | { status: 'not_connected' }
    | { status: 'needs_reauth' }
    | { status: 'missing_scope' }

interface TokenRow extends GoogleConnectionRecord {
  refreshToken: string | null
  accessToken: string | null
  accessTokenExpiresAt: Date | null
}

export interface GoogleRevocationResult {
  attempted: boolean
  revoked: boolean
}

const REJECTED_CLIENT_ERRORS: ReadonlySet<string> = new Set([
  'invalid_client',
  'deleted_client',
  'unauthorized_client',
])

const NOOP_LOGGER: LoggerLike = { set() {} }

function defaultWait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds)
  })
}

function logToken(
  logger: LoggerLike | undefined,
  values: Record<string, unknown>,
) {
  logger?.set({ attributes: { googleToken: values } })
}

async function readTokenRow(
  db: DbClient,
  userId: number,
  clientMode: GoogleConnectionMode,
): Promise<TokenRow | null> {
  const [row] = await db
    .select({
      ...googleConnectionRecordColumns,
      refreshToken: schema.googleConnections.refreshToken,
      accessToken: schema.googleConnections.accessToken,
      accessTokenExpiresAt: schema.googleConnections.accessTokenExpiresAt,
    })
    .from(schema.googleConnections)
    .where(and(
      eq(schema.googleConnections.userId, userId),
      eq(schema.googleConnections.clientMode, clientMode),
    ))
    .limit(1)

  return row ?? null
}

function isAccessTokenFresh(row: TokenRow, now: number): boolean {
  if (!row.accessToken || !row.accessTokenExpiresAt) {
    return false
  }

  return row.accessTokenExpiresAt.getTime() - now
    > GOOGLE_ACCESS_TOKEN_REFRESH_MARGIN_SECONDS * 1000
}

async function decryptToken(cipher: string): Promise<string | null> {
  try {
    return await useDecryptText(cipher)
  } catch {
    return null
  }
}

async function toOkResult(
  row: TokenRow,
): Promise<GoogleAccessTokenResult | null> {
  const accessToken = row.accessToken
    ? await decryptToken(row.accessToken)
    : null

  if (!accessToken) {
    return null
  }

  return { status: 'ok', accessToken, expiresAt: row.accessTokenExpiresAt }
}

function isSameGoogleAccount(latest: TokenRow, row: TokenRow): boolean {
  return latest.googleSubject === row.googleSubject
}

/**
 * `toOkResult` for a row read again during a refresh: `null` when the
 * connection moved to another Google account meanwhile, so a token is only
 * ever handed out for the account the request was checked against.
 */
async function toSameAccountOkResult(
  latest: TokenRow,
  row: TokenRow,
): Promise<GoogleAccessTokenResult | null> {
  if (!isSameGoogleAccount(latest, row)) {
    return null
  }

  return await toOkResult(latest)
}

function refreshFailed() {
  return createError({
    message: 'Google did not refresh the connection',
    status: 502,
    why: 'Google refused to issue a new access token',
    fix: 'Try again in a moment',
  })
}

/** Trying again never helps here: somebody has to repair the client. */
function organizationClientRejected() {
  return createError({
    message: 'Google does not accept the Google client of the organization',
    status: 403,
    code: ORGANIZATION_GOOGLE_REFUSED_CODE,
    why: 'The client was deleted or changed in Google Cloud',
    fix: 'Ask an owner or admin of the organization to check it.',
  })
}

function undecryptable() {
  return createError({
    message: 'Google connection cannot be read',
    status: 500,
    why: 'The stored Google token could not be decrypted with the current '
      + 'encryption key',
    fix: 'Check NUXT_ENCRYPTION_KEY on this deployment',
  })
}

function refreshBusy() {
  return createError({
    message: 'Google connection is busy',
    status: 503,
    why: 'Another request is refreshing the Google token',
    fix: 'Try again in a moment',
  })
}

/**
 * Ends a connection whose refresh token Google no longer accepts. The
 * write only applies while the row still holds the refresh token that
 * failed, so a reconnect or a parallel rotation is never undone. The old
 * access token is revoked best effort, then the Google copies are deleted
 * (unless a copy-making mode is still active, see
 * `GOOGLE_COPY_CLIENT_MODES`); a cleanup failure is left to the hourly
 * sweep. A connection of an organization has neither copies nor Always allow,
 * and it never touches those of the personal space.
 */
async function endAccessAfterInvalidGrant(
  row: TokenRow,
  dependencies: GoogleTokenDependencies,
): Promise<GoogleAccessTokenResult> {
  const logger = dependencies.logger ?? NOOP_LOGGER
  const ended = await dependencies.db
    .update(schema.googleConnections)
    .set({
      status: 'needs_reauth',
      accessToken: null,
      refreshToken: null,
      accessTokenExpiresAt: null,
      updatedAt: new Date((dependencies.now ?? Date.now)()),
    })
    .where(and(
      eq(schema.googleConnections.id, row.id),
      eq(schema.googleConnections.refreshToken, row.refreshToken ?? ''),
    ))
    .returning({ id: schema.googleConnections.id })

  if (ended.length === 0) {
    const latest = await readTokenRow(
      dependencies.db,
      row.userId,
      row.clientMode,
    )

    if (latest?.status === 'active' && latest.accessToken) {
      return await toSameAccountOkResult(latest, row)
        ?? { status: 'needs_reauth' }
    }

    return { status: 'needs_reauth' }
  }

  logToken(logger, { connectionId: row.id, refresh: 'invalid-grant' })

  if (isOrganizationGoogleMode(row.clientMode)) {
    return { status: 'needs_reauth' }
  }

  if (row.clientMode === 'byo') {
    await clearGoogleAlwaysAllow(row.userId, logger, dependencies.db)
  } else {
    await clearGoogleDriveToolAlwaysAllow(row.userId, logger, dependencies.db)
  }

  const now = (dependencies.now ?? Date.now)()
  const accessTokenAlive = !!row.accessToken
    && !!row.accessTokenExpiresAt
    && row.accessTokenExpiresAt.getTime() > now
  const accessToken = accessTokenAlive && row.accessToken
    ? await decryptToken(row.accessToken)
    : null

  if (accessToken) {
    await revokeGoogleToken(accessToken, dependencies.fetchOptions)
  }

  try {
    await deleteGoogleDerivedFiles({
      db: dependencies.db,
      userId: row.userId,
      createdBefore: new Date(now),
      logger,
      storage: dependencies.storage,
    })
  } catch (exception) {
    logToken(logger, {
      connectionId: row.id,
      cleanup: 'failed',
      ...exceptionSummary(exception),
    })
  }

  return { status: 'needs_reauth' }
}

/**
 * The granted scopes after a refresh. An empty answer keeps the stored
 * set. For the client of a person or an organization a refresh can only
 * narrow the stored set, never widen it: Google's answer may list earlier
 * grants of the client that this connection never asked for.
 */
function refreshedScopes(row: TokenRow, scopes: string[]): string[] {
  if (scopes.length === 0) {
    return row.grantedScopes
  }

  if (row.clientMode === 'besidka') {
    return scopes
  }

  const stored = new Set(row.grantedScopes)

  return scopes.filter((scope) => {
    return stored.has(scope)
  })
}

async function storeRefreshedTokens(
  row: TokenRow,
  tokens: GoogleTokenSet,
  dependencies: GoogleTokenDependencies,
): Promise<boolean> {
  const refreshToken = tokens.refreshToken
    ? await useEncryptText(tokens.refreshToken)
    : row.refreshToken
  const saved = await dependencies.db
    .update(schema.googleConnections)
    .set({
      accessToken: await useEncryptText(tokens.accessToken),
      accessTokenExpiresAt: tokens.expiresAt,
      refreshToken,
      grantedScopes: refreshedScopes(row, tokens.scopes),
      updatedAt: new Date((dependencies.now ?? Date.now)()),
    })
    .where(and(
      eq(schema.googleConnections.id, row.id),
      eq(schema.googleConnections.status, 'active'),
      eq(schema.googleConnections.refreshToken, row.refreshToken ?? ''),
    ))
    .returning({ id: schema.googleConnections.id })

  return saved.length > 0
}

/** A connection of an organization ends with the client it was made with. */
function isMadeWithClient(row: TokenRow, client: GoogleOAuthClient): boolean {
  return !isOrganizationGoogleMode(row.clientMode)
    || (
      client.organizationRevision !== undefined
      && client.organizationRevision === row.organizationClientRevision
    )
}

function isClientRejected(result: GoogleTokenResult): boolean {
  return !result.ok && REJECTED_CLIENT_ERRORS.has(result.error ?? '')
}

/** Tells the owners and admins that Google refuses the client they saved. */
export async function settleGoogleClient(
  client: GoogleOAuthClient,
  result: GoogleTokenResult,
  { db, logger }: Pick<GoogleTokenDependencies, 'db' | 'logger'>,
): Promise<void> {
  const isRejected = isClientRejected(result)

  if (client.organizationRevision && (result.ok || isRejected)) {
    await settleOrganizationGoogleClient(
      db,
      client.organizationRevision,
      !isRejected,
      logger,
    )
  }
}

async function performRefresh(
  row: TokenRow,
  dependencies: GoogleTokenDependencies,
): Promise<GoogleAccessTokenResult> {
  const refreshToken = row.refreshToken
    ? await decryptToken(row.refreshToken)
    : null

  if (!refreshToken) {
    logToken(dependencies.logger, {
      connectionId: row.id,
      refresh: 'undecryptable',
    })

    throw undecryptable()
  }

  const client = await resolveGoogleClient(row.clientMode, {
    db: dependencies.db,
    userId: row.userId,
    kv: dependencies.kv,
    logger: dependencies.logger,
  })

  if (!isMadeWithClient(row, client)) {
    return { status: 'needs_reauth' }
  }

  const result = await refreshGoogleAccessToken({
    client,
    refreshToken,
    now: (dependencies.now ?? Date.now)(),
  }, dependencies.fetchOptions)

  await settleGoogleClient(client, result, dependencies)

  if (!result.ok) {
    if (result.error !== 'invalid_grant') {
      logToken(dependencies.logger, {
        connectionId: row.id,
        refresh: 'failed',
        googleError: result.error ?? 'unknown',
      })

      throw client.organizationRevision && isClientRejected(result)
        ? organizationClientRejected()
        : refreshFailed()
    }

    const latest = await readTokenRow(
      dependencies.db,
      row.userId,
      row.clientMode,
    )

    if (
      latest?.status === 'active'
      && latest.refreshToken !== row.refreshToken
    ) {
      logToken(dependencies.logger, {
        connectionId: row.id,
        refresh: 'superseded',
      })

      return await toSameAccountOkResult(latest, row)
        ?? { status: 'needs_reauth' }
    }

    return await endAccessAfterInvalidGrant(row, dependencies)
  }

  if (await storeRefreshedTokens(row, result.tokens, dependencies)) {
    logToken(dependencies.logger, {
      connectionId: row.id,
      refresh: 'refreshed',
      rotated: !!result.tokens.refreshToken,
    })

    return {
      status: 'ok',
      accessToken: result.tokens.accessToken,
      expiresAt: result.tokens.expiresAt,
    }
  }

  logToken(dependencies.logger, { connectionId: row.id, refresh: 'lost-race' })

  const latest = await readTokenRow(
    dependencies.db,
    row.userId,
    row.clientMode,
  )

  if (latest?.status !== 'active') {
    return { status: latest ? 'needs_reauth' : 'not_connected' }
  }

  return await toSameAccountOkResult(latest, row)
    ?? { status: 'needs_reauth' }
}

/**
 * Refreshes under the KV lock. A caller that loses the lock waits up to
 * three times 500 ms for the owner's new token (a new access-token
 * ciphertext on the row); if the owner still holds the lock after that, it
 * gives up with a retryable 503 instead of spending the refresh token
 * twice. When KV itself fails, the refresh runs unlocked and the D1
 * compare-and-set on the refresh-token ciphertext settles the race.
 */
async function refreshUnderLock(
  row: TokenRow,
  dependencies: GoogleTokenDependencies,
): Promise<GoogleAccessTokenResult> {
  const now = dependencies.now ?? Date.now
  const wait = dependencies.wait ?? defaultWait
  let owner: string | null = null
  let lockUnavailable = false

  try {
    owner = await acquireGoogleRefreshLock(dependencies.kv, row.id, now())
  } catch {
    lockUnavailable = true
    logToken(dependencies.logger, {
      connectionId: row.id,
      refresh: 'lock-unavailable',
    })
  }

  if (!owner && !lockUnavailable) {
    for (
      let attempt = 0;
      attempt < GOOGLE_REFRESH_LOCK_WAIT_ATTEMPTS;
      attempt++
    ) {
      await wait(GOOGLE_REFRESH_LOCK_WAIT_MS)

      const latest = await readTokenRow(
        dependencies.db,
        row.userId,
        row.clientMode,
      )

      if (!latest) {
        return { status: 'not_connected' }
      }

      if (latest.status !== 'active') {
        return { status: 'needs_reauth' }
      }

      if (latest.accessToken !== row.accessToken) {
        logToken(dependencies.logger, {
          connectionId: row.id,
          refresh: 'waited',
        })

        return await toSameAccountOkResult(latest, row)
          ?? { status: 'needs_reauth' }
      }
    }

    if (await isGoogleRefreshLockHeld(dependencies.kv, row.id, now())) {
      logToken(dependencies.logger, {
        connectionId: row.id,
        refresh: 'lock-busy',
      })

      throw refreshBusy()
    }
  }

  try {
    if (!owner) {
      return await performRefresh(row, dependencies)
    }

    const latest = await readTokenRow(
      dependencies.db,
      row.userId,
      row.clientMode,
    )

    if (!latest) {
      return { status: 'not_connected' }
    }

    if (
      latest.status !== 'active'
      || !latest.refreshToken
      || !isSameGoogleAccount(latest, row)
    ) {
      return { status: 'needs_reauth' }
    }

    if (
      latest.accessToken !== row.accessToken
      && isAccessTokenFresh(latest, now())
    ) {
      logToken(dependencies.logger, {
        connectionId: row.id,
        refresh: 'already-refreshed',
      })

      const fresh = await toSameAccountOkResult(latest, row)

      if (fresh) {
        return fresh
      }
    }

    return await performRefresh(latest, dependencies)
  } finally {
    if (owner) {
      await releaseGoogleRefreshLock(dependencies.kv, row.id, owner)
    }
  }
}

/** The client the organization has now. Null for a personal connection. */
async function assertOrganizationGate(
  { userId, clientMode, toolName }: GoogleAccessTokenRequest,
  { db, kv, logger }: GoogleTokenDependencies,
): Promise<string | null> {
  const organizationId = readOrganizationIdOfGoogleMode(clientMode)

  if (organizationId === null) {
    return null
  }

  const { client } = await assertOrganizationGoogleAccess({
    db,
    userId,
    organizationId,
    kv,
    logger,
    toolName: toolName ?? '',
  })

  return client.revision
}

/**
 * A valid Google access token for the user and client mode. The only place
 * that decrypts Google tokens. Returns the cached token while it has more
 * than two minutes left, otherwise refreshes under the KV lock, stores the
 * new encrypted tokens (and a rotated refresh token when Google sends
 * one). `invalid_grant` ends the connection (`needs_reauth`, tokens
 * cleared, Google copies deleted). Network failures, timeouts and other
 * Google errors throw and never end the connection. A token is never
 * logged or returned to a browser by this function. A bring-your-own
 * token, cached or refreshed, is handed out only after the verified
 * email and `google.byo` gate (`assertGoogleByoAllowed`, plus the
 * `requiredFeatureFlags`, such as `google.gmail` for a Gmail tool, in the
 * same fresh feature read), which throws a 404. With
 * `expectedGoogleSubject`, a connection that is now on another Google
 * account answers `needs_reauth` with no token and changes nothing; a row
 * read again during the refresh must stay on the account of the first read.
 * A token of an organization's connection needs the gate of that organization
 * for the named tool (`assertOrganizationGoogleAccess`), and a connection made
 * with another client than the one saved now answers `needs_reauth`.
 */
export async function getGoogleAccessToken(
  request: GoogleAccessTokenRequest,
  dependencies: GoogleTokenDependencies,
): Promise<GoogleAccessTokenResult> {
  if (request.clientMode === 'byo') {
    await assertGoogleByoAllowed({
      db: dependencies.db,
      userId: request.userId,
      kv: dependencies.kv,
      logger: dependencies.logger,
      ...(request.requiredFeatureFlags
        ? { requiredFlags: request.requiredFeatureFlags }
        : {}),
    })
  }

  const organizationRevision = await assertOrganizationGate(
    request,
    dependencies,
  )
  const row = await readTokenRow(
    dependencies.db,
    request.userId,
    request.clientMode,
  )

  if (!row) {
    return { status: 'not_connected' }
  }

  if (row.organizationClientRevision !== organizationRevision) {
    return { status: 'needs_reauth' }
  }

  if (row.status === 'revoked') {
    return { status: 'not_connected' }
  }

  if (
    request.expectedGoogleSubject !== undefined
    && row.googleSubject !== request.expectedGoogleSubject
  ) {
    logToken(dependencies.logger, {
      connectionId: row.id,
      account: 'changed',
    })

    return { status: 'needs_reauth' }
  }

  if (row.status !== 'active' || !row.refreshToken) {
    return { status: 'needs_reauth' }
  }

  if (
    request.requiredScopes
    && !hasScopes(row.grantedScopes, request.requiredScopes)
  ) {
    return { status: 'missing_scope' }
  }

  if (isAccessTokenFresh(row, (dependencies.now ?? Date.now)())) {
    const cached = await toOkResult(row)

    if (cached) {
      return cached
    }
  }

  return await refreshUnderLock(row, dependencies)
}

/**
 * `getGoogleAccessToken` for callers that need a token or a 4xx: 404 when
 * the user never connected, 409 when Google access ended or a required
 * scope is missing.
 */
export async function requireGoogleAccessToken(
  request: GoogleAccessTokenRequest,
  dependencies: GoogleTokenDependencies,
): Promise<{ accessToken: string, expiresAt: Date | null }> {
  const result = await getGoogleAccessToken(request, dependencies)

  if (result.status === 'ok') {
    return { accessToken: result.accessToken, expiresAt: result.expiresAt }
  }

  if (result.status === 'not_connected') {
    throw createError({
      message: 'Google is not connected',
      status: 404,
      why: 'There is no Google connection for this account',
      fix: 'Connect Google on the Connectors page',
    })
  }

  throw createError({
    message: 'Reconnect Google',
    status: 409,
    why: result.status === 'missing_scope'
      ? 'The Google connection does not grant the access this needs'
      : 'Google no longer accepts the stored authorization',
    fix: 'Connect Google again on the Connectors page',
  })
}

export interface SaveGoogleConnectionInput {
  userId: number
  clientMode: GoogleConnectionMode
  /** Which client of the organization made it. */
  organizationClientRevision?: string
  subject: string
  email: string | null
  scopes: string[]
  accessToken: string
  accessTokenExpiresAt: Date | null
  refreshToken: string | null
}

/**
 * Creates or replaces the connection of a user and mode with encrypted
 * tokens and status `active`. A null refresh token keeps the stored one;
 * the caller only passes null for a reconnect of the same Google account
 * that still has one.
 */
export async function saveGoogleConnection(
  db: DbClient,
  input: SaveGoogleConnectionInput,
): Promise<string> {
  const now = new Date()
  const encryptedAccessToken = await useEncryptText(input.accessToken)
  const encryptedRefreshToken = input.refreshToken
    ? await useEncryptText(input.refreshToken)
    : null
  const changes = {
    googleSubject: input.subject,
    googleEmail: input.email,
    grantedScopes: input.scopes,
    accessToken: encryptedAccessToken,
    accessTokenExpiresAt: input.accessTokenExpiresAt,
    status: 'active' as const,
    organizationId: readOrganizationIdOfGoogleMode(input.clientMode),
    organizationClientRevision: input.organizationClientRevision ?? null,
    updatedAt: now,
    ...(encryptedRefreshToken ? { refreshToken: encryptedRefreshToken } : {}),
  }
  const [row] = await db
    .insert(schema.googleConnections)
    .values({
      userId: input.userId,
      clientMode: input.clientMode,
      refreshToken: encryptedRefreshToken,
      createdAt: now,
      ...changes,
    })
    .onConflictDoUpdate({
      target: [
        schema.googleConnections.userId,
        schema.googleConnections.clientMode,
      ],
      set: changes,
    })
    .returning({ id: schema.googleConnections.id })

  return row!.id
}

export interface GoogleConnectionTokenState extends GoogleConnectionRecord {
  hasRefreshToken: boolean
}

/**
 * The connection of a mode plus whether it still holds a refresh token,
 * in one read and without decrypting anything: the start route asks for
 * consent again only when it does not, and the callback keeps the stored
 * refresh token on a reconnect of the same account.
 */
export async function readGoogleConnectionTokenState(
  db: DbClient,
  userId: number,
  clientMode: GoogleConnectionMode,
): Promise<GoogleConnectionTokenState | null> {
  const row = await readTokenRow(db, userId, clientMode)

  if (!row) {
    return null
  }

  return {
    id: row.id,
    userId: row.userId,
    clientMode: row.clientMode,
    googleSubject: row.googleSubject,
    googleEmail: row.googleEmail,
    grantedScopes: row.grantedScopes,
    status: row.status,
    organizationClientRevision: row.organizationClientRevision,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    hasRefreshToken: row.status === 'active' && !!row.refreshToken,
  }
}

async function revokeTokenRow(
  row: Pick<TokenRow, 'refreshToken' | 'accessToken'>,
  fetchOptions?: GoogleFetchOptions,
): Promise<GoogleRevocationResult> {
  const cipher = row.refreshToken ?? row.accessToken

  if (!cipher) {
    return { attempted: false, revoked: false }
  }

  const token = await decryptToken(cipher)

  if (!token) {
    return { attempted: true, revoked: false }
  }

  return {
    attempted: true,
    revoked: await revokeGoogleToken(token, fetchOptions),
  }
}

/**
 * Revokes the grant of a row at Google (the refresh token, which ends the
 * whole grant, or the access token when no refresh token is left). Best
 * effort: a failure is logged and reported as `revoked: false`.
 */
async function revokeReadConnection(
  row: TokenRow,
  options: { fetchOptions?: GoogleFetchOptions, logger?: LoggerLike },
): Promise<GoogleRevocationResult> {
  let result: GoogleRevocationResult

  try {
    result = await revokeTokenRow(row, options.fetchOptions)
  } catch (exception) {
    logToken(options.logger, {
      connectionId: row.id,
      revokeError: exception instanceof Error ? exception.name : 'unknown',
    })
    result = { attempted: true, revoked: false }
  }

  logToken(options.logger, {
    connectionId: row.id,
    revokeAttempted: result.attempted,
    revoked: result.revoked,
  })

  return result
}

/**
 * Clears the tokens of a row and marks it `revoked`, so the hourly sweep can
 * finish the file cleanup if the caller could not. Only while the row still
 * holds the tokens that were read: a connect or a refresh that saved others
 * in the meantime keeps them, so no token is wiped before it was revoked.
 */
async function clearReadConnection(
  db: DbClient,
  row: TokenRow,
): Promise<boolean> {
  const { refreshToken, accessToken, id } = schema.googleConnections
  const cleared = await db
    .update(schema.googleConnections)
    .set({
      status: 'revoked',
      accessToken: null,
      refreshToken: null,
      accessTokenExpiresAt: null,
      updatedAt: new Date(),
    })
    .where(and(
      eq(id, row.id),
      row.refreshToken === null
        ? isNull(refreshToken)
        : eq(refreshToken, row.refreshToken),
      row.accessToken === null
        ? isNull(accessToken)
        : eq(accessToken, row.accessToken),
    ))
    .returning({ id })

  return cleared.length > 0
}

/**
 * Ends the stored connection of one client mode without deleting its row:
 * revokes the grant at Google and clears the tokens. When the tokens changed
 * between the read and the clear, it reads and revokes the new ones too
 * (BES-494). `revoked` is true only when every grant it found was revoked. A
 * failure to read the row, or a row that keeps changing, is thrown, never
 * read as "no connection", so a caller that deletes something after it (the
 * stored own client) stops instead of leaving live tokens behind.
 *
 * With `organizationClientRevision` it ends only a connection made with that
 * client, so a member who connected again with a new one keeps it (BES-828).
 */
export async function endStoredGoogleConnection(
  db: DbClient,
  userId: number,
  clientMode: GoogleConnectionMode,
  options: {
    fetchOptions?: GoogleFetchOptions
    logger?: LoggerLike
    organizationClientRevision?: string | null
  } = {},
): Promise<GoogleRevocationResult & { connectionId: string | null }> {
  const { organizationClientRevision: revision } = options
  const revocations: GoogleRevocationResult[] = []
  let connectionId: string | null = null

  for (let attempt = 0; attempt < GOOGLE_END_ATTEMPTS; attempt += 1) {
    const stored = await readTokenRow(db, userId, clientMode)
    const isOther = revision !== undefined
      && stored?.organizationClientRevision !== revision
    const row = isOther ? null : stored

    if (row) {
      connectionId = row.id
      revocations.push(await revokeReadConnection(row, options))
    }

    if (!row || await clearReadConnection(db, row)) {
      const attempted = revocations.filter(entry => entry.attempted)

      return {
        connectionId,
        attempted: attempted.length > 0,
        revoked: attempted.length > 0
          && attempted.every(entry => entry.revoked),
      }
    }
  }

  throw createError({
    message: 'The Google connection could not be ended',
    status: 409,
    why: 'The connection kept changing while it was being ended',
    fix: 'Try again in a moment',
  })
}

/**
 * Revokes every Google grant a user holds, one connection at a time and
 * within a deadline, for account deletion. Never throws and never blocks
 * the deletion on Google's answer.
 */
export async function revokeAllGoogleConnectionsOfUser(
  db: Pick<DbClient, 'select'>,
  userId: number,
  options: {
    fetchOptions?: GoogleFetchOptions
    deadlineMs?: number
    now?: () => number
  } = {},
): Promise<{ attempted: number, revoked: number }> {
  const now = options.now ?? Date.now
  const deadlineMs = options.deadlineMs ?? GOOGLE_PURGE_REVOKE_DEADLINE_MS
  const deadline = now() + deadlineMs
  const result = { attempted: 0, revoked: 0 }

  try {
    const rows = await db
      .select({
        refreshToken: schema.googleConnections.refreshToken,
        accessToken: schema.googleConnections.accessToken,
      })
      .from(schema.googleConnections)
      .where(eq(schema.googleConnections.userId, userId))

    for (const row of rows) {
      const remainingMs = deadline - now()

      if (remainingMs <= 0) {
        break
      }

      const revocation = await revokeTokenRow(row, {
        ...options.fetchOptions,
        timeoutMs: Math.min(
          remainingMs,
          options.fetchOptions?.timeoutMs ?? GOOGLE_FETCH_TIMEOUT_MS,
        ),
      })

      result.attempted += revocation.attempted ? 1 : 0
      result.revoked += revocation.revoked ? 1 : 0
    }
  } catch {
    return result
  }

  return result
}

export const GOOGLE_STALE_CONNECTION_AGE_MS = 24 * 60 * 60 * 1000
export const GOOGLE_STALE_CONNECTION_LIMIT = 10

export interface GoogleStaleConnectionResult {
  checked: number
  active: number
  ended: number
  failed: number
}

/**
 * Detects a revoke made at Google, which Besidka is never told about: the
 * hourly sweep refreshes up to ten active connections whose access token
 * expired more than a day ago, oldest first. A refresh that answers
 * `invalid_grant` runs the normal access-ended path; a successful one moves
 * the connection out of the list for another day. Refreshing costs the
 * user nothing. Failures are counted, never thrown. A connection of an
 * organization is left out: it is checked by its next call, and a gate that
 * refuses it would keep it first in this list forever.
 */
export async function validateStaleGoogleConnections(
  dependencies: GoogleTokenDependencies & { limit?: number },
): Promise<GoogleStaleConnectionResult> {
  const now = (dependencies.now ?? Date.now)()
  const connections = schema.googleConnections
  const result: GoogleStaleConnectionResult = {
    checked: 0,
    active: 0,
    ended: 0,
    failed: 0,
  }
  const rows = await dependencies.db
    .select({
      userId: connections.userId,
      clientMode: connections.clientMode,
    })
    .from(connections)
    .where(and(
      eq(connections.status, 'active'),
      isNull(connections.organizationId),
      or(
        isNull(connections.accessTokenExpiresAt),
        lt(
          connections.accessTokenExpiresAt,
          new Date(now - GOOGLE_STALE_CONNECTION_AGE_MS),
        ),
      ),
    ))
    .orderBy(asc(connections.accessTokenExpiresAt))
    .limit(dependencies.limit ?? GOOGLE_STALE_CONNECTION_LIMIT)

  for (const row of rows) {
    result.checked += 1

    try {
      const outcome = await getGoogleAccessToken(row, dependencies)

      if (outcome.status === 'ok') {
        result.active += 1
      } else {
        result.ended += 1
      }
    } catch {
      result.failed += 1
    }
  }

  return result
}
