import { createError } from 'evlog'
import { GOOGLE_BYO_CALLBACK_PATH } from '#shared/utils/google-byo'
import {
  GOOGLE_SCOPES,
  isCapabilityAllowedForClient,
  GOOGLE_CAPABILITIES,
  GOOGLE_SCOPE_CAPABILITIES,
} from '#shared/utils/google-scopes'
import type { GoogleClientMode, GoogleScope } from '#shared/utils/google-scopes'
import {
  GOOGLE_ORGANIZATION_CALLBACK_PATH,
  isOrganizationGoogleMode,
  readOrganizationIdOfGoogleMode,
} from '#shared/utils/organization-google'
import type { GoogleConnectionMode, OrganizationGoogleMode } from '#shared/utils/organization-google'
import type { FeatureKv } from '~~/server/utils/features/evaluate'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { assertGoogleByoAllowed } from '~~/server/utils/google/byo-access'
import { readGoogleByoClient } from '~~/server/utils/google/byo-client'
import {
  assertOrganizationGoogleAccess,
} from '~~/server/utils/organizations/google-access'
import {
  readOrganizationGoogleCredentials,
} from '~~/server/utils/organizations/google-client'

export const GOOGLE_CONNECTION_CALLBACK_PATH = '/api/v1/google/oauth/callback'

export interface GoogleOAuthClient {
  clientMode: GoogleConnectionMode
  clientId: string
  clientSecret: string
  dedicated: boolean
  /** Only for the client of an organization: which saved one it is. */
  organizationRevision?: string
}

export interface GoogleClientContext {
  db: ReturnType<typeof useDb>
  userId: number
  kv?: FeatureKv
  logger?: LoggerLike
}

/**
 * What each client mode always asks for when it connects. Besidka's client
 * asks for `drive.file`, `openid`, the email scope (the email is shown on
 * the connection card) and `userinfo.profile`, which Google's Picker needs
 * to run on the access token alone where the browser blocks Google's
 * cookies in the Picker frame (BES-483); it never asks for a Calendar scope
 * (Calendar runs on the bring-your-own client only). The bring-your-own
 * client asks
 * for `openid` and the email scope plus the capabilities the owner ticks at
 * connect time (`getConnectionScopes`).
 */
export const GOOGLE_CONNECTION_SCOPES: Readonly<
  Record<GoogleClientMode, readonly GoogleScope[]>
> = {
  besidka: [
    GOOGLE_SCOPES.openid,
    GOOGLE_SCOPES.email,
    GOOGLE_SCOPES.profile,
    GOOGLE_SCOPES.driveFile,
  ],
  byo: [GOOGLE_SCOPES.openid, GOOGLE_SCOPES.email],
}

/**
 * The scopes a grant must hold to be saved at all. The bring-your-own
 * client has no fixed entry: its required set is what the owner asked for
 * (`requiredConnectionScopes`).
 */
export const GOOGLE_CONNECTION_REQUIRED_SCOPES: Readonly<
  Record<GoogleClientMode, readonly GoogleScope[]>
> = {
  besidka: [GOOGLE_SCOPES.driveFile],
  byo: [],
}

const BYO_CAPABILITY_SCOPES: ReadonlySet<string> = new Set(
  GOOGLE_CAPABILITIES.flatMap((capability) => {
    if (
      capability === 'identity'
      || !isCapabilityAllowedForClient(capability, 'byo')
    ) {
      return []
    }

    return GOOGLE_SCOPE_CAPABILITIES[capability].scopes
  }),
)

/**
 * Keeps only scopes a capability of the bring-your-own client grants, so
 * a stored state or a caller can never widen a request beyond the scope
 * map in `shared/utils/google-scopes.ts`.
 */
export function filterByoCapabilityScopes(
  scopes: readonly string[],
): GoogleScope[] {
  return [...new Set(scopes)].filter((scope): scope is GoogleScope => {
    return BYO_CAPABILITY_SCOPES.has(scope)
  })
}

/** The client of an organization asks for the same as the own client. */
export function getConnectionScopes(
  clientMode: GoogleConnectionMode,
  capabilityScopes: readonly string[] = [],
): GoogleScope[] {
  if (clientMode === 'besidka') {
    return [...GOOGLE_CONNECTION_SCOPES.besidka]
  }

  return [
    ...GOOGLE_CONNECTION_SCOPES.byo,
    ...filterByoCapabilityScopes(capabilityScopes),
  ]
}

export function requiredConnectionScopes(
  clientMode: GoogleConnectionMode,
  capabilityScopes: readonly string[] = [],
): GoogleScope[] {
  if (clientMode === 'besidka') {
    return [...GOOGLE_CONNECTION_REQUIRED_SCOPES.besidka]
  }

  return filterByoCapabilityScopes(capabilityScopes)
}

export function getGoogleCallbackPath(
  clientMode: GoogleConnectionMode,
): string {
  if (isOrganizationGoogleMode(clientMode)) {
    return GOOGLE_ORGANIZATION_CALLBACK_PATH
  }

  return clientMode === 'byo'
    ? GOOGLE_BYO_CALLBACK_PATH
    : GOOGLE_CONNECTION_CALLBACK_PATH
}

export function buildGoogleRedirectUri(
  origin: string,
  clientMode: GoogleConnectionMode,
): string {
  return `${origin}${getGoogleCallbackPath(clientMode)}`
}

function notConfigured() {
  return createError({
    message: 'Google is not configured',
    status: 503,
    why: 'The Google OAuth client id or secret is missing on this server',
    fix: 'Set NUXT_GOOGLE_DRIVE_CLIENT_ID and NUXT_GOOGLE_DRIVE_CLIENT_SECRET',
  })
}

function byoClientMissing() {
  return createError({
    message: 'Your Google OAuth client is not saved',
    status: 409,
    why: 'No client id and secret of your own Google OAuth client are stored',
    fix: 'Save your client id and secret on the Google tab of API Keys',
  })
}

function byoContextMissing() {
  return createError({
    message: 'Not found',
    status: 404,
    why: 'The bring-your-own Google client needs the user it belongs to',
  })
}

function readDedicatedClient(): { clientId: string, clientSecret: string } {
  const config = useRuntimeConfig()

  return {
    clientId: String(config.googleDriveClientId ?? ''),
    clientSecret: String(config.googleDriveClientSecret ?? ''),
  }
}

/**
 * Whether Drive connections run on their own OAuth client
 * (`NUXT_GOOGLE_DRIVE_CLIENT_ID` and `_SECRET`) instead of the sign-in
 * client. Required before `google.drive` leaves `internal`: Google revokes
 * per client and user, so on the shared client a disconnect also ends the
 * user's "Sign in with Google" consent.
 */
export function isDedicatedGoogleClientConfigured(): boolean {
  const dedicated = readDedicatedClient()

  return !!dedicated.clientId && !!dedicated.clientSecret
}

/**
 * Whether `clientId` is one of Besidka's own OAuth clients (the sign-in
 * client or the dedicated Drive client). Such a client must never be saved
 * as the owner's own client: its grants and revokes would mix with every
 * user's sign-in and Drive connection.
 */
export function isBesidkaGoogleClientId(clientId: string): boolean {
  const config = useRuntimeConfig()
  const besidkaClientIds = [
    String(config.googleClientId ?? ''),
    String(config.googleDriveClientId ?? ''),
  ].filter(Boolean)

  return besidkaClientIds.includes(clientId)
}

async function resolveByoClient(
  context: GoogleClientContext | undefined,
): Promise<GoogleOAuthClient> {
  if (!context) {
    throw byoContextMissing()
  }

  await assertGoogleByoAllowed(context)

  const stored = await readGoogleByoClient(
    context.db,
    context.userId,
    context.logger,
  )

  if (!stored || isBesidkaGoogleClientId(stored.clientId)) {
    throw byoClientMissing()
  }

  return { clientMode: 'byo', ...stored, dedicated: true }
}

function organizationClientMissing() {
  return createError({
    message: 'The Google client of the organization was changed',
    status: 409,
    why: 'An owner or admin replaced or deleted it a moment ago',
    fix: 'Reload the page and connect Google again',
  })
}

/** Only for a member who may use it now, and never another client. */
async function resolveOrganizationClient(
  clientMode: OrganizationGoogleMode,
  context: GoogleClientContext | undefined,
): Promise<GoogleOAuthClient> {
  const organizationId = readOrganizationIdOfGoogleMode(clientMode)

  if (!context || organizationId === null) {
    throw byoContextMissing()
  }

  const { client } = await assertOrganizationGoogleAccess({
    ...context,
    organizationId,
  })
  const credentials = await readOrganizationGoogleCredentials(context.db, {
    organizationId,
    revision: client.revision,
  })

  if (!credentials || isBesidkaGoogleClientId(credentials.clientId)) {
    throw organizationClientMissing()
  }

  return {
    clientMode,
    ...credentials,
    dedicated: true,
    organizationRevision: client.revision,
  }
}

/**
 * The OAuth client for a mode. Besidka's mode uses the dedicated Drive
 * client when it is configured, otherwise the sign-in client from the
 * private runtime config. The bring-your-own mode first passes the
 * verified email and `google.byo` gate (`assertGoogleByoAllowed`) for the
 * user in `context`, then reads the user's stored client; it never falls
 * back to Besidka's client. The mode of an organization passes the gate of
 * that organization (`assertOrganizationGoogleAccess`). Never logs or
 * returns the secret to a browser.
 */
export async function resolveGoogleClient(
  clientMode: GoogleConnectionMode,
  context?: GoogleClientContext,
): Promise<GoogleOAuthClient> {
  if (isOrganizationGoogleMode(clientMode)) {
    return await resolveOrganizationClient(clientMode, context)
  }

  if (clientMode === 'byo') {
    return await resolveByoClient(context)
  }

  if (isDedicatedGoogleClientConfigured()) {
    return { clientMode, ...readDedicatedClient(), dedicated: true }
  }

  const config = useRuntimeConfig()
  const clientId = String(config.googleClientId ?? '')
  const clientSecret = String(config.googleClientSecret ?? '')

  if (!clientId || !clientSecret) {
    throw notConfigured()
  }

  return { clientMode, clientId, clientSecret, dedicated: false }
}
