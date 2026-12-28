import type { KVNamespace, R2Bucket } from '@cloudflare/workers-types'
import type { GoogleConnectResult } from '#shared/utils/google-connections'
import { hasScopes } from '#shared/utils/google-scopes'
import type { GoogleClientMode } from '#shared/utils/google-scopes'
import type { GoogleConnectionMode } from '#shared/utils/organization-google'
import {
  isOrganizationGoogleMode,
  readOrganizationIdOfGoogleMode,
} from '#shared/utils/organization-google'
import {
  createOAuthState,
  createPkcePair,
} from '~~/server/utils/connectors/oauth-client'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import type { LoggerLike } from '~~/server/utils/files/logger'
import {
  deleteGoogleByoClient,
  isStoredGoogleByoClient,
} from '~~/server/utils/google/byo-client'
import { deleteGoogleDerivedFiles } from '~~/server/utils/google/access-ended'
import {
  clearGoogleAlwaysAllow,
  clearGoogleAlwaysAllowOrThrow,
  clearGoogleDriveToolAlwaysAllow,
  clearGoogleDriveToolAlwaysAllowOrThrow,
} from '~~/server/utils/google/tool-permissions'
import {
  buildGoogleRedirectUri,
  filterByoCapabilityScopes,
  getConnectionScopes,
  requiredConnectionScopes,
  resolveGoogleClient,
} from '~~/server/utils/google/client'
import type { GoogleOAuthClient } from '~~/server/utils/google/client'
import type { GoogleFetchOptions } from '~~/server/utils/google/http'
import {
  buildGoogleAuthorizationUrl,
  exchangeGoogleCode,
  readGoogleIdentity,
  revokeGoogleToken,
} from '~~/server/utils/google/oauth'
import type { GoogleTokenSet } from '~~/server/utils/google/oauth'
import { saveGoogleOAuthState } from '~~/server/utils/google/oauth-state'
import type { GoogleOAuthState } from '~~/server/utils/google/oauth-state'
import {
  deleteRevokedGoogleConnection,
  readGoogleConnection,
} from '~~/server/utils/google/store'
import {
  endStoredGoogleConnection,
  readGoogleConnectionTokenState,
  saveGoogleConnection,
  settleGoogleClient,
} from '~~/server/utils/google/tokens'
import {
  checkOrganizationGoogleAccess,
} from '~~/server/utils/organizations/google-access'

type DbClient = ReturnType<typeof useDb>
type FileStorage = Pick<R2Bucket, 'delete'>

export class GoogleConnectionError extends Error {
  constructor(readonly code: string) {
    super(code)
  }
}

export type GoogleCompletion
  = | { kind: 'done', result: GoogleConnectResult }
    | { kind: 'restart-with-consent' }

function logConnection(logger: LoggerLike, values: Record<string, unknown>) {
  logger.set({ attributes: { google: values } })
}

/**
 * Creates the single-use state (KV, ten minutes, bound to the user and the
 * client mode, holding the PKCE verifier, the exact redirect URI, the
 * checked return path and, for the bring-your-own client, the capability
 * scopes the owner asked for) and returns Google's consent URL. Consent is
 * asked again when no refresh token is stored for the mode or when the
 * caller forces it; a reconnect passes the stored Google subject as
 * `login_hint`, never the email. `excludedScopes` are left out of the
 * request even when the stored grant holds them (the Calendar scopes while
 * `google.calendar` is off), so the connection then drops them. A connection
 * of an organization asks for exactly the scopes that its owners and admins
 * turned on, so a scope they turned off leaves with the next connect.
 */
export async function startGoogleConnection(input: {
  db: DbClient
  kv: KVNamespace
  userId: number
  clientMode: GoogleConnectionMode
  origin: string
  returnTo: string
  logger: LoggerLike
  capabilityScopes?: readonly string[]
  excludedScopes?: readonly string[]
  forceConsent?: boolean
  now?: number
}): Promise<{ authorizationUrl: string }> {
  const client = await resolveGoogleClient(input.clientMode, {
    db: input.db,
    userId: input.userId,
    kv: input.kv,
    logger: input.logger,
  })
  const redirectUri = buildGoogleRedirectUri(input.origin, input.clientMode)
  const existing = await readGoogleConnectionTokenState(
    input.db,
    input.userId,
    input.clientMode,
  )
  const keptScopes = existing?.status === 'active'
    && input.clientMode === 'byo'
    ? existing.grantedScopes
    : []
  const excludedScopes = input.excludedScopes ?? []
  const requestedScopes = input.clientMode !== 'besidka'
    ? filterByoCapabilityScopes([
      ...(input.capabilityScopes ?? []),
      ...keptScopes,
    ]).filter(scope => !excludedScopes.includes(scope))
    : undefined

  if (requestedScopes?.length === 0) {
    throw new GoogleConnectionError('GOOGLE_NO_CAPABILITY')
  }
  const forcedConsent = input.forceConsent === true
  const promptConsent = forcedConsent || !existing?.hasRefreshToken
  const state = createOAuthState()
  const pkce = await createPkcePair()

  await saveGoogleOAuthState(input.kv, state, {
    userId: input.userId,
    clientMode: input.clientMode,
    codeVerifier: pkce.verifier,
    redirectUri,
    returnTo: input.returnTo,
    forcedConsent,
    createdAt: input.now ?? Date.now(),
    ...(requestedScopes ? { requestedScopes } : {}),
  })

  logConnection(input.logger, {
    step: 'start',
    clientMode: input.clientMode,
    reconnect: !!existing,
    promptConsent,
    forcedConsent,
    dedicatedClient: client.dedicated,
    requestedScopeCount: requestedScopes?.length ?? null,
  })

  return {
    authorizationUrl: buildGoogleAuthorizationUrl({
      client,
      redirectUri,
      scopes: getConnectionScopes(input.clientMode, requestedScopes),
      state,
      codeChallenge: pkce.challenge,
      loginHint: forcedConsent ? null : existing?.googleSubject ?? null,
      promptConsent,
    }),
  }
}

/**
 * What a callback stores as granted. The request asks Google to include
 * earlier grants (`include_granted_scopes=true`), so the answer can hold
 * more than this flow asked for. For the client of a person or of an
 * organization only the granted scopes that were requested (the ticked
 * capabilities, which start already includes the kept ones) plus identity
 * are stored, so the stored set never claims access nobody asked for here.
 * Besidka's client keeps Google's answer as before.
 */
function scopesToStore(
  clientMode: GoogleConnectionMode,
  granted: readonly string[],
  requested: readonly string[],
): string[] {
  if (clientMode === 'besidka') {
    return [...granted]
  }

  const allowed = new Set<string>([
    ...requested,
    ...getConnectionScopes('byo'),
  ])

  return granted.filter((scope) => {
    return allowed.has(scope)
  })
}

async function revokeFreshTokens(
  tokens: GoogleTokenSet,
  fetchOptions?: GoogleFetchOptions,
): Promise<void> {
  await revokeGoogleToken(
    tokens.refreshToken ?? tokens.accessToken,
    fetchOptions,
  )
}

/**
 * Deletes the user's Google Always allow rows before a connection is saved
 * that is not an update of an active connection of the same Google account
 * (a new row, a revoked or `needs_reauth` row, or a different account). A
 * failed delete refuses the connect with a retryable code and revokes the
 * fresh grant: nothing is saved while an `allow` given for another
 * connection, or one a failed clear at the end of the old one left behind,
 * could still apply to the new one. Disconnect and `invalid_grant` keep the
 * non-blocking clears, because they must always finish. `clear` is
 * `clearGoogleDriveToolAlwaysAllowOrThrow` for Besidka's Drive connection,
 * which clears only the picked-file Drive tools.
 */
async function clearAlwaysAllowBeforeSaving(
  input: {
    db: DbClient
    oauthState: GoogleOAuthState
    logger: LoggerLike
    fetchOptions?: GoogleFetchOptions
  },
  freshTokens: GoogleTokenSet,
  clear: typeof clearGoogleAlwaysAllowOrThrow = clearGoogleAlwaysAllowOrThrow,
): Promise<void> {
  try {
    await clear(
      input.oauthState.userId,
      input.logger,
      input.db,
    )
  } catch {
    await revokeFreshTokens(freshTokens, input.fetchOptions)

    throw new GoogleConnectionError('GOOGLE_PERMISSION_RESET_FAILED')
  }
}

/**
 * Refuses a bring-your-own connect whose client was removed or replaced
 * after the code exchange: the stored client must still be the one that
 * made the grant. The fresh grant is revoked best effort and nothing is
 * saved, so a connect that races a client change or a removal never leaves
 * a live token behind.
 */
async function assertByoClientUnchanged(
  input: {
    db: DbClient
    oauthState: GoogleOAuthState
    logger: LoggerLike
    fetchOptions?: GoogleFetchOptions
  },
  client: { clientId: string, clientSecret: string },
  freshTokens: GoogleTokenSet,
): Promise<void> {
  const unchanged = await isStoredGoogleByoClient(
    input.db,
    input.oauthState.userId,
    { clientId: client.clientId, clientSecret: client.clientSecret },
  )

  if (unchanged) {
    return
  }

  await revokeFreshTokens(freshTokens, input.fetchOptions)
  logConnection(input.logger, { step: 'client-check', outcome: 'changed' })

  throw new GoogleConnectionError('GOOGLE_CLIENT_CHANGED')
}

/**
 * The same check once more, right after the connection was saved. The check
 * before it and the save are two steps, so a removal or a replacement of the
 * client can finish between them. `changeGoogleByoClient` looks for a
 * connection once more after the client changed: one saved before that look
 * is ended there, and one saved after it finds the changed client here and
 * ends itself (BES-494).
 */
async function endConnectionOfChangedByoClient(
  input: {
    db: DbClient
    oauthState: GoogleOAuthState
    logger: LoggerLike
    storage?: FileStorage
    fetchOptions?: GoogleFetchOptions
  },
  client: { clientId: string, clientSecret: string },
): Promise<void> {
  const { db, oauthState, logger } = input
  const unchanged = await isStoredGoogleByoClient(db, oauthState.userId, {
    clientId: client.clientId,
    clientSecret: client.clientSecret,
  })

  if (unchanged) {
    return
  }

  await disconnectGoogleConnection({
    db,
    userId: oauthState.userId,
    clientMode: 'byo',
    logger,
    storage: input.storage,
    fetchOptions: input.fetchOptions,
  })
  logConnection(logger, {
    step: 'client-check',
    outcome: 'changed-after-save',
  })

  throw new GoogleConnectionError('GOOGLE_CLIENT_CHANGED')
}

/**
 * Finishes a connection after the callback checked the state: exchanges
 * the code with the PKCE verifier and the stored redirect URI, refuses a
 * grant without `drive.file` on Besidka's client, or without any of the
 * requested capability scopes on the bring-your-own client (revoking the
 * fresh tokens). A bring-your-own grant that holds only some of them is
 * saved with exactly the scopes Google granted and reported as `partial`,
 * never as a full connection. It reads the Google
 * account from the ID token and saves the connection. Nothing is changed
 * before the grant is known to be usable: when Google sent no refresh token
 * and none can be kept, the user is sent back to Google once with
 * `prompt=consent` instead. Only then does a different Google account
 * replace the old one: its grant is revoked and its copies are deleted
 * first, and if that cleanup cannot finish the new grant is revoked. A
 * bring-your-own connect re-reads the stored client right before saving
 * and is refused (`GOOGLE_CLIENT_CHANGED`, fresh grant revoked) when it is
 * gone or no longer the client that made the grant, and checks it once more
 * right after saving, so a removal at the same moment leaves nothing live.
 */
export async function completeGoogleConnection(input: {
  db: DbClient
  oauthState: GoogleOAuthState
  code: string
  logger: LoggerLike
  storage?: FileStorage
  fetchOptions?: GoogleFetchOptions
  now?: number
}): Promise<GoogleCompletion> {
  const { db, oauthState, logger } = input
  const now = input.now ?? Date.now()
  const requiredScopes = requiredConnectionScopes(
    oauthState.clientMode,
    oauthState.requestedScopes,
  )

  if (requiredScopes.length === 0) {
    throw new GoogleConnectionError('GOOGLE_STATE_SCOPES_INVALID')
  }

  const client = await resolveGoogleClient(oauthState.clientMode, {
    db,
    userId: oauthState.userId,
    logger,
  })
  const exchange = await exchangeGoogleCode({
    client,
    code: input.code,
    codeVerifier: oauthState.codeVerifier,
    redirectUri: oauthState.redirectUri,
    now,
  }, input.fetchOptions)

  await settleGoogleClient(client, exchange, { db, logger })

  if (!exchange.ok) {
    logConnection(logger, {
      step: 'exchange',
      googleError: exchange.error ?? 'unknown',
    })

    throw new GoogleConnectionError('GOOGLE_TOKEN_FAILED')
  }

  const { tokens } = exchange
  const grantedRequired = requiredScopes.filter((scope) => {
    return hasScopes(tokens.scopes, [scope])
  })
  const isPartial = grantedRequired.length < requiredScopes.length
  const isUsable = oauthState.clientMode !== 'besidka'
    ? grantedRequired.length > 0
    : !isPartial

  if (!isUsable) {
    await revokeFreshTokens(tokens, input.fetchOptions)
    logConnection(logger, {
      step: 'scopes',
      outcome: 'missing_scope',
      grantedScopeCount: tokens.scopes.length,
    })

    return { kind: 'done', result: 'missing_scope' }
  }

  const identity = readGoogleIdentity(tokens.idToken, client.clientId, now)

  if (!identity) {
    await revokeFreshTokens(tokens, input.fetchOptions)

    throw new GoogleConnectionError('GOOGLE_IDENTITY_INVALID')
  }

  const existing = await readGoogleConnectionTokenState(
    db,
    oauthState.userId,
    oauthState.clientMode,
  )
  const isSameAccount = existing?.googleSubject === identity.subject
  const canKeepRefreshToken = isSameAccount && !!existing?.hasRefreshToken

  if (!tokens.refreshToken && !canKeepRefreshToken) {
    logConnection(logger, {
      step: 'refresh-token',
      outcome: oauthState.forcedConsent ? 'missing' : 'restart',
      differentAccount: !!existing && !isSameAccount,
    })

    if (oauthState.forcedConsent) {
      throw new GoogleConnectionError('GOOGLE_NO_REFRESH_TOKEN')
    }

    return { kind: 'restart-with-consent' }
  }

  const isActiveSameAccount = !!existing
    && isSameAccount
    && existing.status === 'active'

  if (
    !isActiveSameAccount
    && !isOrganizationGoogleMode(oauthState.clientMode)
  ) {
    await clearAlwaysAllowBeforeSaving(
      input,
      tokens,
      oauthState.clientMode === 'byo'
        ? clearGoogleAlwaysAllowOrThrow
        : clearGoogleDriveToolAlwaysAllowOrThrow,
    )
  }

  if (existing && !isSameAccount) {
    await replaceDifferentAccount(input, existing.id, tokens, now)
  }

  if (oauthState.clientMode === 'byo') {
    await assertByoClientUnchanged(input, client, tokens)
  }

  if (!await canUseOrganizationClient(input, client)) {
    await revokeFreshTokens(tokens, input.fetchOptions)
    logConnection(logger, { step: 'client-check', outcome: 'changed' })

    throw new GoogleConnectionError('GOOGLE_CLIENT_CHANGED')
  }

  const connectionId = await saveGoogleConnection(db, {
    userId: oauthState.userId,
    clientMode: oauthState.clientMode,
    organizationClientRevision: client.organizationRevision,
    subject: identity.subject,
    email: identity.email,
    scopes: scopesToStore(
      oauthState.clientMode,
      tokens.scopes,
      requiredScopes,
    ),
    accessToken: tokens.accessToken,
    accessTokenExpiresAt: tokens.expiresAt,
    refreshToken: tokens.refreshToken,
  })

  if (oauthState.clientMode === 'byo') {
    await endConnectionOfChangedByoClient(input, client)
  }

  if (!await canUseOrganizationClient(input, client)) {
    await disconnectGoogleConnection({
      db,
      userId: oauthState.userId,
      clientMode: oauthState.clientMode,
      logger,
      fetchOptions: input.fetchOptions,
    })
    logConnection(logger, {
      step: 'client-check',
      outcome: 'changed-after-save',
    })

    throw new GoogleConnectionError('GOOGLE_CLIENT_CHANGED')
  }

  logConnection(logger, {
    step: 'connected',
    connectionId,
    clientMode: oauthState.clientMode,
    replacedAccount: !!existing && !isSameAccount,
    grantedScopeCount: tokens.scopes.length,
    partial: isPartial,
  })

  return { kind: 'done', result: isPartial ? 'partial' : 'connected' }
}

/**
 * Whether the person may still use this client of the organization. Asked
 * right before the connection is saved and once more after it: somebody who
 * was removed, or a client that was replaced, at the same moment must not
 * leave a live token behind. True for a personal connection.
 */
async function canUseOrganizationClient(
  { db, oauthState, logger }: {
    db: DbClient
    oauthState: GoogleOAuthState
    logger: LoggerLike
  },
  client: GoogleOAuthClient,
): Promise<boolean> {
  const organizationId = readOrganizationIdOfGoogleMode(oauthState.clientMode)

  if (organizationId === null) {
    return true
  }

  const access = await checkOrganizationGoogleAccess({
    db,
    userId: oauthState.userId,
    organizationId,
    logger,
  })

  return access.verdict === 'allowed'
    && access.client?.revision === client.organizationRevision
}

async function replaceDifferentAccount(
  input: {
    db: DbClient
    oauthState: GoogleOAuthState
    logger: LoggerLike
    storage?: FileStorage
    fetchOptions?: GoogleFetchOptions
  },
  connectionId: string,
  freshTokens: GoogleTokenSet,
  now: number,
): Promise<void> {
  const { db, oauthState, logger } = input

  await endStoredGoogleConnection(
    db,
    oauthState.userId,
    oauthState.clientMode,
    { fetchOptions: input.fetchOptions, logger },
  )

  if (isOrganizationGoogleMode(oauthState.clientMode)) {
    return
  }

  let complete = false

  try {
    const cleanup = await deleteGoogleDerivedFiles({
      db,
      userId: oauthState.userId,
      createdBefore: new Date(now),
      logger,
      storage: input.storage,
    })

    complete = cleanup.complete
  } catch (exception) {
    logConnection(logger, {
      step: 'replace-cleanup',
      connectionId,
      ...exceptionSummary(exception),
    })
  }

  if (!complete) {
    await revokeFreshTokens(freshTokens, input.fetchOptions)

    throw new GoogleConnectionError('GOOGLE_CLEANUP_PENDING')
  }
}

/**
 * The Always allow a connection takes with it when it ends: every Google
 * tool for the own client, only the picked-file Drive tools for Besidka's
 * client. Never throws: a disconnect must always finish.
 */
async function clearAlwaysAllowOnEnd(
  userId: number,
  clientMode: GoogleClientMode,
  logger: LoggerLike,
  db: DbClient,
): Promise<void> {
  if (clientMode === 'byo') {
    await clearGoogleAlwaysAllow(userId, logger, db)

    return
  }

  await clearGoogleDriveToolAlwaysAllow(userId, logger, db)
}

export interface GoogleDisconnectResult {
  disconnected: boolean
  revoked: boolean
  filesDeleted: number
  filesPending: boolean
}

/**
 * Disconnects one client mode: revokes the grant at Google (best effort;
 * a failure is logged with ids only and reported to the caller), clears
 * the tokens and marks the row `revoked`, deletes the Google copies made
 * before this moment, and deletes the row only when that cleanup finished
 * and the row is still `revoked`. Otherwise the row stays for the hourly
 * sweep, which finishes the cleanup and removes it. A connection of an
 * organization has no copies and no Always allow, so only its row goes.
 */
export async function disconnectGoogleConnection(input: {
  db: DbClient
  userId: number
  clientMode: GoogleConnectionMode
  logger: LoggerLike
  storage?: FileStorage
  fetchOptions?: GoogleFetchOptions
  /** Ends the connection only when it was made with this client. */
  organizationClientRevision?: string | null
  now?: number
}): Promise<GoogleDisconnectResult> {
  const { db, userId, clientMode, logger, organizationClientRevision } = input
  const revocation = await endStoredGoogleConnection(
    db,
    userId,
    clientMode,
    { fetchOptions: input.fetchOptions, logger, organizationClientRevision },
  )

  if (isOrganizationGoogleMode(clientMode)) {
    if (revocation.connectionId) {
      await deleteRevokedGoogleConnection(db, revocation.connectionId)
    }

    return {
      disconnected: revocation.connectionId !== null,
      revoked: revocation.revoked || !revocation.attempted,
      filesDeleted: 0,
      filesPending: false,
    }
  }

  if (!revocation.connectionId) {
    await clearAlwaysAllowOnEnd(userId, clientMode, logger, db)

    return {
      disconnected: false,
      revoked: false,
      filesDeleted: 0,
      filesPending: false,
    }
  }

  const connectionId = revocation.connectionId
  const endedAt = new Date(input.now ?? Date.now())

  await clearAlwaysAllowOnEnd(userId, clientMode, logger, db)

  let filesDeleted = 0
  let complete = false

  try {
    const cleanup = await deleteGoogleDerivedFiles({
      db,
      userId,
      createdBefore: endedAt,
      logger,
      storage: input.storage,
    })

    filesDeleted = cleanup.deleted
    complete = cleanup.complete
  } catch (exception) {
    logConnection(logger, {
      step: 'disconnect-cleanup',
      connectionId,
      ...exceptionSummary(exception),
    })
  }

  if (complete) {
    await deleteRevokedGoogleConnection(db, connectionId)
  }

  const revoked = revocation.revoked || !revocation.attempted

  logConnection(logger, {
    step: 'disconnect',
    connectionId,
    revokeAttempted: revocation.attempted,
    revoked,
    filesDeleted,
    filesPending: !complete,
  })

  return {
    disconnected: true,
    revoked,
    filesDeleted,
    filesPending: !complete,
  }
}

export interface GoogleByoClientRemovalResult {
  deleted: boolean
  connectionEnded: boolean
  revoked: boolean
}

/**
 * Deletes or replaces the stored own client (`change`) together with the
 * connection made with it. The connection ends first, so a request that is
 * cut or fails there leaves the client in place and the user can try again.
 * A connect that finished at the same moment may have saved a connection
 * after that, so it is looked up once more after the change and ended too
 * (BES-494). No connection of the new client can exist yet: it needs a new
 * consent at Google.
 */
export async function changeGoogleByoClient<T>(
  input: {
    db: DbClient
    userId: number
    logger: LoggerLike
    storage?: FileStorage
    fetchOptions?: GoogleFetchOptions
  },
  change: () => Promise<T>,
): Promise<{ changed: T, connectionEnded: boolean, revoked: boolean }> {
  const { db, userId } = input
  const first = await disconnectGoogleConnection({ ...input, clientMode: 'byo' })
  const changed = await change()
  const late = await readGoogleConnection(db, userId, 'byo')

  if (!late || late.status === 'revoked') {
    return {
      changed,
      connectionEnded: first.disconnected,
      revoked: first.revoked,
    }
  }

  const second = await disconnectGoogleConnection({ ...input, clientMode: 'byo' })

  return {
    changed,
    connectionEnded: true,
    revoked: second.revoked && (first.revoked || !first.disconnected),
  }
}

/**
 * Removes everything the own Google client left: the connection ends
 * (revoked at Google on a best-effort basis, which needs the token only,
 * tokens cleared, Always allow grants back to Needs approval, Google copies
 * cleaned up) and the stored client is deleted (`changeGoogleByoClient`),
 * then the grants are cleared once more so none survives a connect that
 * raced the removal. That last clear is fail-closed
 * (`clearGoogleAlwaysAllowOrThrow`): when it fails, the removal throws, so
 * the caller never answers success while an Always allow is left. Safe to
 * repeat: with no client and no connection it only clears leftover grants.
 * If the connection cannot be read or cleared, it throws and the client
 * stays, so no live token is ever left without its client.
 */
export async function removeGoogleByoClient(input: {
  db: DbClient
  userId: number
  logger: LoggerLike
  storage?: FileStorage
  fetchOptions?: GoogleFetchOptions
}): Promise<GoogleByoClientRemovalResult> {
  const { db, userId, logger } = input
  const removal = await changeGoogleByoClient(input, async () => {
    return await deleteGoogleByoClient(db, userId)
  })

  await clearGoogleAlwaysAllowOrThrow(userId, logger, db)

  return {
    deleted: removal.changed,
    connectionEnded: removal.connectionEnded,
    revoked: removal.revoked,
  }
}
