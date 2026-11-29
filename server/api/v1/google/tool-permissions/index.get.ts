import { defineEventHandler } from 'nuxt/server'
import { loadGoogleToolPermissionModes } from '~~/server/utils/google/tool-permissions'
import {
  requireGoogleToolPermissionsAccess,
  resolveGoogleToolPermissionClients,
  toGoogleOwnDriveClientReason,
  toGoogleToolPermissionEntries,
} from '~~/server/utils/google/tool-permissions-route'
import { useRequestLogger } from '~~/server/utils/logging/request-logger'

/**
 * The Google tools the signed-in user may reach, each with the user's mode
 * for it: "blocked", "ask" (the default, with no stored row) or "allow"
 * (Always allow, only for a tool that can be always allowed on the client
 * that runs it now, which each entry says with `alwaysAllowable` and
 * `client`). A stored "allow" of a picked-file Drive tool reads as "ask"
 * while Besidka's client runs it. `ownDriveClient` says whether those tools
 * run on the own client, or which condition is missing.
 */
export default defineEventHandler(async (event) => {
  const {
    userId,
    reachable,
    byoVerdict,
  } = await requireGoogleToolPermissionsAccess(event, { write: false })
  const clients = await resolveGoogleToolPermissionClients(
    userId,
    byoVerdict,
    useRequestLogger(event),
  )

  return {
    tools: toGoogleToolPermissionEntries(
      reachable,
      await loadGoogleToolPermissionModes(userId, useDb(), clients),
      clients,
    ),
    ownDriveClient: toGoogleOwnDriveClientReason(clients.ownClient),
  }
})
