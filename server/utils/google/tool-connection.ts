import type { KVNamespace } from '@cloudflare/workers-types'
import {
  isOrganizationGoogleMode,
} from '#shared/utils/organization-google'
import type { GoogleConnectionMode } from '#shared/utils/organization-google'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { getGoogleAccessToken } from '~~/server/utils/google/tokens'
import type { GoogleAccessTokenResult } from '~~/server/utils/google/tokens'

type DbClient = ReturnType<typeof useDb>
type TokenFailureStatus = Exclude<GoogleAccessTokenResult['status'], 'ok'>

const OWN_CLIENT_TEXT: Readonly<Record<TokenFailureStatus, string>> = {
  not_connected: 'Your own Google client is not connected. Connect it in '
    + 'your Besidka settings.',
  needs_reauth: 'Google no longer accepts the connection to your own Google '
    + 'client. Reconnect it in your Besidka settings.',
  missing_scope: 'Your own Google client was connected without the access '
    + 'this tool needs. Add it in your Besidka settings.',
}

const ORGANIZATION_TEXT: Readonly<Record<TokenFailureStatus, string>> = {
  not_connected: 'The user has not connected Google for this organization. '
    + 'They can connect it on the Connectors page.',
  needs_reauth: 'The Google connection for this organization has ended. The '
    + 'user can connect Google again on the Connectors page.',
  missing_scope: 'The user connected Google for this organization without '
    + 'the access this tool needs. They can connect Google again on the '
    + 'Connectors page and allow it.',
}

const UNAVAILABLE_TEXT = 'Your own Google client is not available for this '
  + 'account.'

const UNREACHABLE_TEXT = 'Besidka could not get a Google access token. Try '
  + 'again in a moment.'

export interface GoogleToolConnection {
  db: DbClient
  kv: KVNamespace
  logger: LoggerLike
  userId: number
  connectionMode?: GoogleConnectionMode
  expectedGoogleSubject?: string
}

export interface GoogleToolTokenNeeds {
  toolName: string
  requiredScopes: readonly string[]
  requiredFeatureFlags?: readonly string[]
}

export type GoogleToolTokenResult
  = | { ok: true, accessToken: string }
    | {
      ok: false
      outcome: TokenFailureStatus | 'token_unavailable'
      code?: 'unavailable'
      message: string
      status: number
    }

function readRefusal(exception: unknown): string | null {
  const error = exception as {
    message?: unknown
    fix?: unknown
    status?: unknown
  }

  if (error.status !== 403 || typeof error.message !== 'string') {
    return null
  }

  return typeof error.fix === 'string'
    ? `${error.message}. ${error.fix}`
    : error.message
}

/**
 * The access token of one tool call, or the words the model gets instead.
 * The tools of the own client and of an organization's client are the same
 * tools, and only the connection behind them differs (BES-828).
 */
export async function getGoogleToolAccessToken(
  connection: GoogleToolConnection,
  needs: GoogleToolTokenNeeds,
): Promise<GoogleToolTokenResult> {
  const { db, kv, logger, userId, expectedGoogleSubject } = connection
  const clientMode = connection.connectionMode ?? 'byo'
  const isOrganization = isOrganizationGoogleMode(clientMode)

  try {
    const result = await getGoogleAccessToken(
      {
        userId,
        clientMode,
        requiredScopes: needs.requiredScopes,
        ...(isOrganization ? { toolName: needs.toolName } : {}),
        ...(needs.requiredFeatureFlags && !isOrganization
          ? { requiredFeatureFlags: needs.requiredFeatureFlags }
          : {}),
        ...(expectedGoogleSubject ? { expectedGoogleSubject } : {}),
      },
      { db, kv, logger },
    )

    if (result.status === 'ok') {
      return { ok: true, accessToken: result.accessToken }
    }

    const texts = isOrganization ? ORGANIZATION_TEXT : OWN_CLIENT_TEXT

    return {
      ok: false,
      outcome: result.status,
      message: texts[result.status],
      status: 409,
    }
  } catch (exception) {
    const refusal = isOrganization ? readRefusal(exception) : null

    if (refusal !== null) {
      return {
        ok: false,
        outcome: 'not_connected',
        code: 'unavailable',
        message: refusal,
        status: 403,
      }
    }

    if ((exception as { status?: unknown }).status === 404) {
      return {
        ok: false,
        outcome: 'not_connected',
        code: 'unavailable',
        message: UNAVAILABLE_TEXT,
        status: 404,
      }
    }

    return {
      ok: false,
      outcome: 'token_unavailable',
      message: UNREACHABLE_TEXT,
      status: 502,
    }
  }
}
