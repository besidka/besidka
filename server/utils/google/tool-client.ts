import { GOOGLE_SCOPES, hasScopes } from '#shared/utils/google-scopes'
import {
  GOOGLE_PICKED_DRIVE_TOOL_NAMES,
  findGoogleCatalogTool,
  resolveGoogleToolClient,
} from '#shared/utils/google-tool-catalog'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { checkGoogleByoAccess } from '~~/server/utils/google/byo-access'
import type {
  GoogleByoAccessVerdict,
  GoogleByoFeatureState,
} from '~~/server/utils/google/byo-access'
import { readGoogleConnection } from '~~/server/utils/google/store'
import type { GoogleConnectionRecord } from '~~/server/utils/google/store'
import type { GoogleToolClientOf } from '~~/server/utils/google/tool-permissions'
import { GOOGLE_DRIVE_PICKED_TOKEN } from '~~/server/utils/google/tokens'
import type { GoogleTokenSpec } from '~~/server/utils/google/tokens'

type DbClient = ReturnType<typeof useDb>

export type GoogleOwnDriveClientState
  = | 'usable'
    | 'no-flag'
    | Exclude<GoogleByoAccessVerdict, 'allowed'>
    | 'none'
    | 'revoked'
    | 'needs_reauth'
    | 'no-scope'
    | 'besidka-not-active'
    | 'other-account'

/**
 * Which client runs each Google tool in one send or one request, and the
 * token each asks for. `ownClient` is `usable` when the picked-file Drive
 * tools may run on the owner's own client, else the reason they stay on
 * Besidka's client; `grantedScopes` are the own client's scopes when it is
 * usable, else empty.
 */
export interface GoogleToolClients extends GoogleToolClientOf {
  ownClient: GoogleOwnDriveClientState
  grantedScopes: readonly string[]
  tokenOf: (toolName: string) => GoogleTokenSpec
}

interface OwnDriveClient {
  state: GoogleOwnDriveClientState
  scopes: readonly string[]
  googleSubject?: string
}

function buildGoogleToolClients(own: OwnDriveClient): GoogleToolClients {
  const ownClient = own.state
  const ownScopes = own.scopes
  const usable = ownClient === 'usable' ? { grantedScopes: ownScopes } : null
  const boundSubject = usable ? own.googleSubject : undefined
  const resolve = (toolName: string) => {
    const tool = findGoogleCatalogTool(toolName)

    return tool ? resolveGoogleToolClient(tool, usable) : null
  }

  return {
    ownClient,
    grantedScopes: usable ? ownScopes : [],
    clientOf: (toolName) => {
      return resolve(toolName)?.client ?? 'besidka'
    },
    tokenOf: (toolName) => {
      const resolved = resolve(toolName)

      if (!resolved) {
        return GOOGLE_DRIVE_PICKED_TOKEN
      }

      return {
        clientMode: resolved.client,
        requiredScopes: resolved.requiredScopes,
        ...(resolved.client === 'byo' && boundSubject
          ? { expectedGoogleSubject: boundSubject }
          : {}),
      }
    },
  }
}

/**
 * The clients of a caller that resolved nothing: every tool on its catalog
 * client, so the picked-file Drive tools stay on Besidka's client.
 */
export function catalogGoogleToolClients(): GoogleToolClients {
  return buildGoogleToolClients({ state: 'no-flag', scopes: [] })
}

function hasOwnDriveScope(scopes: readonly string[]): boolean {
  return GOOGLE_PICKED_DRIVE_TOOL_NAMES.some((toolName) => {
    const tool = findGoogleCatalogTool(toolName)

    return tool?.ownClientScopes?.some((scope) => {
      return hasScopes(scopes, [scope])
    }) === true
  })
}

function isActiveBesidkaDrive(
  connection: GoogleConnectionRecord | null,
): connection is GoogleConnectionRecord {
  return connection !== null
    && connection.status === 'active'
    && hasScopes(connection.grantedScopes, [GOOGLE_SCOPES.driveFile])
}

function byoStateOf(
  connection: GoogleConnectionRecord | null,
): GoogleOwnDriveClientState | null {
  if (!connection) {
    return 'none'
  }

  if (connection.status === 'revoked') {
    return 'revoked'
  }

  return connection.status === 'active' ? null : 'needs_reauth'
}

async function resolveOwnDriveClient(input: {
  db: DbClient
  userId: number
  logger?: LoggerLike
  featureState?: GoogleByoFeatureState
  byoActive?: boolean
  besidka?: GoogleConnectionRecord | null
  byo?: GoogleConnectionRecord | null
  verdict?: GoogleByoAccessVerdict
}): Promise<OwnDriveClient> {
  if (input.byoActive === false) {
    return { state: 'no-flag', scopes: [] }
  }

  const byo = input.byo !== undefined
    ? input.byo
    : await readGoogleConnection(input.db, input.userId, 'byo')
  const byoState = byoStateOf(byo)

  if (byoState || !byo) {
    return { state: byoState ?? 'none', scopes: [] }
  }

  const verdict = input.verdict ?? await checkGoogleByoAccess({
    db: input.db,
    userId: input.userId,
    ...(input.logger ? { logger: input.logger } : {}),
    ...(input.featureState ? { featureState: input.featureState } : {}),
  })

  if (verdict !== 'allowed') {
    return { state: verdict, scopes: [] }
  }

  if (!hasOwnDriveScope(byo.grantedScopes)) {
    return { state: 'no-scope', scopes: [] }
  }

  const besidka = input.besidka !== undefined
    ? input.besidka
    : await readGoogleConnection(input.db, input.userId, 'besidka')

  if (!isActiveBesidkaDrive(besidka)) {
    return { state: 'besidka-not-active', scopes: [] }
  }

  if (
    !byo.googleSubject
    || !besidka.googleSubject
    || byo.googleSubject !== besidka.googleSubject
  ) {
    return { state: 'other-account', scopes: [] }
  }

  return {
    state: 'usable',
    scopes: byo.grantedScopes,
    googleSubject: byo.googleSubject,
  }
}

/**
 * Decides which client runs the picked-file Drive tools (list, read, save)
 * for one user. They run on the user's own client only when all hold: the
 * own client's connection is active, the verified email and `google.byo`
 * gate answers `allowed`, the own connection grants `drive.readonly` or
 * `drive`, Besidka's Drive connection is active with `drive.file` (still
 * needed to offer the tools at all), and both connections are on the same
 * Google account (`googleSubject`). Each tool then needs its own scope: list
 * and read take `drive.readonly`, else `drive`; save needs `drive`, so with
 * `drive.readonly` alone the reads run on the own client and the save on
 * Besidka's. Otherwise every tool stays on its catalog client. A token
 * spec for the own client carries that account as `expectedGoogleSubject`,
 * so a reconnect to another account after this resolution gets no token.
 *
 * `byoActive: false` answers `no-flag` with no query; `byo`, `besidka` and
 * `verdict` let a caller reuse rows and a gate verdict it already has
 * (`undefined` reads, `null` means no row). Logs the state only, never an
 * id or an email.
 */
export async function resolveGoogleToolClients(input: {
  db: DbClient
  userId: number
  logger?: LoggerLike
  featureState?: GoogleByoFeatureState
  byoActive?: boolean
  besidka?: GoogleConnectionRecord | null
  byo?: GoogleConnectionRecord | null
  verdict?: GoogleByoAccessVerdict
}): Promise<GoogleToolClients> {
  const own = await resolveOwnDriveClient(input)

  input.logger?.set({
    attributes: { google: { driveToolClient: own.state } },
  })

  return buildGoogleToolClients(own)
}
