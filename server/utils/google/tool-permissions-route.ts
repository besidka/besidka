import type { RequestEvent } from 'nuxt/server'
import { GOOGLE_BYO_FEATURE_FLAG } from '#shared/utils/google-byo'
import type { GoogleClientMode } from '#shared/utils/google-scopes'
import {
  GOOGLE_TOOL_CATALOG,
  isGoogleToolAlwaysAllowable,
} from '#shared/utils/google-tool-catalog'
import type {
  GoogleOwnDriveClientReason,
  GoogleService,
  GoogleToolCatalogEntry,
  GoogleToolPermissionMode,
} from '#shared/utils/google-tool-catalog'
import { createFeatureUnavailableError } from '~~/server/utils/features/guards'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { checkGoogleByoAccess } from '~~/server/utils/google/byo-access'
import type { GoogleByoAccessVerdict } from '~~/server/utils/google/byo-access'
import {
  GOOGLE_FEATURE_FLAG,
  isGoogleDocsEditFeatureActive,
  isGoogleFeatureActive,
  requireGoogleAccess,
} from '~~/server/utils/google/route'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'
import { resolveGoogleToolClients } from '~~/server/utils/google/tool-client'
import type {
  GoogleOwnDriveClientState,
  GoogleToolClients,
} from '~~/server/utils/google/tool-client'
import { pickGoogleToolPermissionMode } from '~~/server/utils/google/tool-permissions'
import type { GoogleToolPermissionModes } from '~~/server/utils/google/tool-permissions'

export interface GoogleToolPermissionEntry {
  name: string
  service: GoogleService
  mode: GoogleToolPermissionMode
  alwaysAllowable: boolean
  client: GoogleClientMode
}

export interface ReachableGoogleTools {
  tools: GoogleToolCatalogEntry[]
  byoVerdict: GoogleByoAccessVerdict
}

/**
 * The catalog tools this user may reach, by the same flags that offer them
 * in a chat: the Drive tools of Besidka's client need `google.drive` active
 * (and `google.docs-edit` for the in-place Google Docs tools),
 * every tool of the user's own client needs the `google.byo` gate
 * (and `google.gmail` or `google.calendar` for those services).
 * A user who reaches none gets the 404 of an unavailable feature, so a
 * setting for a tool they cannot use is never stored or shown. Also answers
 * the own client's gate verdict, so the routes resolve the tools' clients
 * without running the gate again.
 */
export async function listReachableGoogleTools(
  event: RequestEvent,
  userId: number,
): Promise<ReachableGoogleTools> {
  const logger = useRequestLogger(event)
  const reachableFlags = new Set<string>()

  if (await isGoogleFeatureActive(event)) {
    reachableFlags.add(GOOGLE_FEATURE_FLAG)

    if (await isGoogleDocsEditFeatureActive(event)) {
      reachableFlags.add('google.docs-edit')
    }
  }

  const db = useDb()
  const byoVerdict = await checkGoogleByoAccess({ db, userId, logger })

  if (byoVerdict === 'allowed') {
    reachableFlags.add(GOOGLE_BYO_FEATURE_FLAG)

    const byoFlags = new Set(
      GOOGLE_TOOL_CATALOG
        .filter(tool => tool.client === 'byo')
        .map(tool => tool.flag)
        .filter(flag => flag !== GOOGLE_BYO_FEATURE_FLAG),
    )

    for (const flag of byoFlags) {
      const verdict = await checkGoogleByoAccess({
        db,
        userId,
        logger,
        requiredFlags: [flag],
      })

      if (verdict === 'allowed') {
        reachableFlags.add(flag)
      }
    }
  }

  return {
    tools: GOOGLE_TOOL_CATALOG.filter((tool) => {
      return reachableFlags.has(tool.flag)
    }),
    byoVerdict,
  }
}

/**
 * Each tool with the user's mode, the client that runs it now and whether
 * Always allow is available there. `modes` must be read for the same
 * `clients`.
 */
export function toGoogleToolPermissionEntries(
  tools: readonly GoogleToolCatalogEntry[],
  modes: GoogleToolPermissionModes,
  clients: GoogleToolClients,
): GoogleToolPermissionEntry[] {
  return tools.map((tool) => {
    const client = clients.clientOf(tool.name)

    return {
      name: tool.name,
      service: tool.service,
      mode: pickGoogleToolPermissionMode(tool.name, modes),
      alwaysAllowable: isGoogleToolAlwaysAllowable(tool, client),
      client,
    }
  })
}

const OWN_DRIVE_CLIENT_REASONS: Readonly<
  Record<GoogleOwnDriveClientState, GoogleOwnDriveClientReason>
> = {
  'usable': 'usable',
  'no-flag': 'not-available',
  'not-eligible': 'not-available',
  'flag-off': 'not-available',
  'none': 'no-own-client',
  'revoked': 'no-own-client',
  'needs_reauth': 'own-client-needs-reconnect',
  'no-scope': 'no-drive-access',
  'besidka-not-active': 'besidka-needs-reconnect',
  'other-account': 'other-account',
}

export function toGoogleOwnDriveClientReason(
  state: GoogleOwnDriveClientState,
): GoogleOwnDriveClientReason {
  return OWN_DRIVE_CLIENT_REASONS[state]
}

/**
 * The clients of the user's Google tools for the permission routes, from
 * the gate verdict `listReachableGoogleTools` already has: a user the gate
 * refuses costs no connection read.
 */
export async function resolveGoogleToolPermissionClients(
  userId: number,
  byoVerdict: GoogleByoAccessVerdict,
  logger: LoggerLike,
): Promise<GoogleToolClients> {
  return await resolveGoogleToolClients({
    db: useDb(),
    userId,
    logger,
    byoActive: byoVerdict === 'allowed',
    verdict: byoVerdict,
  })
}

/**
 * The gate of the Google tool permission routes, in this order: the
 * same-origin guard (the write guard for a `PUT`), a session, the tools the
 * user may reach (a 404 when there are none). The write limit of 60 changes
 * a minute is counted by the `PUT` route itself, per user and target, once
 * the body names a target (`enforceGoogleRateLimit`), so two quick changes of
 * different tools never share a KV key; it fails closed when KV cannot
 * count. Returns the session user id, the reachable tools and the own
 * client's gate verdict; the routes only ever touch that user's rows.
 */
export async function requireGoogleToolPermissionsAccess(
  event: RequestEvent,
  options: { write: boolean },
): Promise<{
  userId: number
  reachable: GoogleToolCatalogEntry[]
  byoVerdict: GoogleByoAccessVerdict
}> {
  let reachable: ReachableGoogleTools = {
    tools: [],
    byoVerdict: 'not-eligible',
  }
  const userId = await requireGoogleAccess(event, {
    write: options.write,
    rateLimit: 'none',
    feature: false,
    authorize: async (sessionUserId) => {
      reachable = await listReachableGoogleTools(event, sessionUserId)

      if (!reachable.tools.length) {
        throw createFeatureUnavailableError()
      }
    },
  })

  return {
    userId,
    reachable: reachable.tools,
    byoVerdict: reachable.byoVerdict,
  }
}
