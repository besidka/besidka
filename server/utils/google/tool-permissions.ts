import { and, eq, inArray } from 'drizzle-orm'
import { createError } from 'evlog'
import { GOOGLE_TOOL_NAME_PREFIX } from '#shared/utils/google-tool-approvals'
import type { GoogleToolKind } from '#shared/utils/google-tool-approvals'
import type { GoogleClientMode } from '#shared/utils/google-scopes'
import {
  GOOGLE_PICKED_DRIVE_TOOL_NAMES,
  GOOGLE_TOOL_CATALOG,
  GOOGLE_TOOL_DEFAULT_MODE,
  isGoogleToolAlwaysAllowable,
  readGoogleToolPermissionMode,
} from '#shared/utils/google-tool-catalog'
import type {
  GoogleService,
  GoogleToolCatalogEntry,
  GoogleToolPermissionMode,
} from '#shared/utils/google-tool-catalog'
import * as schema from '~~/server/db/schema'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import type { LoggerLike } from '~~/server/utils/files/logger'

type DbClient = ReturnType<typeof useDb>

export type GoogleToolPermissionModes
  = ReadonlyMap<string, GoogleToolPermissionMode>

export type GoogleToolPermissionTarget
  = | { tool: string }
    | { service: GoogleService }
    | { service: GoogleService, kind: GoogleToolKind }

/**
 * The client that runs each Google tool, from `resolveGoogleToolClients`.
 * Code that has none passes nothing, and the catalog client counts.
 */
export interface GoogleToolClientOf {
  clientOf: (toolName: string) => GoogleClientMode
}

/**
 * The raw stored value of each Google tool that has a row, from one read of
 * the user's `besidka_tool_permissions` rows, keeping only names that start
 * with `google__`.
 */
export async function readStoredGoogleToolModes(
  userId: number,
  db: DbClient = useDb(),
): Promise<Map<string, string>> {
  const rows = await db.select({
    toolName: schema.besidkaToolPermissions.toolName,
    mode: schema.besidkaToolPermissions.mode,
  })
    .from(schema.besidkaToolPermissions)
    .where(eq(schema.besidkaToolPermissions.userId, userId))

  return new Map(rows
    .filter(row => row.toolName.startsWith(GOOGLE_TOOL_NAME_PREFIX))
    .map(row => [row.toolName, row.mode]))
}

/**
 * Whether a stored "allow" exists for a picked-file Drive tool, the only
 * case where the client that runs a tool changes what a row means. Callers
 * resolve the clients only then, so a user without one costs no query.
 */
export function hasStoredPickedDriveAllow(
  stored: ReadonlyMap<string, string>,
): boolean {
  return GOOGLE_PICKED_DRIVE_TOOL_NAMES.some((toolName) => {
    return stored.get(toolName) === 'allow'
  })
}

/**
 * The modes the stored values mean (`readGoogleToolPermissionMode`), with
 * each "allow" read for the client that runs the tool (`clients`, else the
 * catalog client). A stored "allow" for a tool that cannot be always allowed
 * on that client reads as "ask" and its row stays; an unknown value reads as
 * "blocked", because an unreadable setting must not let a tool run or be
 * offered. A tool with no row is not in the map and means "ask".
 */
export function toGoogleToolPermissionModes(
  stored: ReadonlyMap<string, string>,
  clients?: GoogleToolClientOf,
): Map<string, GoogleToolPermissionMode> {
  const modes = new Map<string, GoogleToolPermissionMode>()

  for (const [toolName, mode] of stored) {
    modes.set(
      toolName,
      readGoogleToolPermissionMode(toolName, mode, clients?.clientOf(toolName)),
    )
  }

  return modes
}

/**
 * The mode of each Google tool that has a row, from one read
 * (`readStoredGoogleToolModes`, then `toGoogleToolPermissionModes` with the
 * clients the caller resolved, else the catalog clients).
 */
export async function loadGoogleToolPermissionModes(
  userId: number,
  db: DbClient = useDb(),
  clients?: GoogleToolClientOf,
): Promise<Map<string, GoogleToolPermissionMode>> {
  return toGoogleToolPermissionModes(
    await readStoredGoogleToolModes(userId, db),
    clients,
  )
}

/**
 * The effective mode of a Google tool from already loaded modes, with no
 * I/O: the stored one, else "ask".
 */
export function pickGoogleToolPermissionMode(
  toolName: string,
  modes: GoogleToolPermissionModes,
): GoogleToolPermissionMode {
  return modes.get(toolName) ?? GOOGLE_TOOL_DEFAULT_MODE
}

/**
 * Turns every Google Always allow of the user back to Needs approval, by
 * deleting the `allow` rows of the catalog tools. Called when the own
 * client's connection ends (disconnect, `invalid_grant`, or a different
 * Google account replacing it), so a permission given for one account never
 * runs against another. Rows with any other mode (Blocked) stay. A failure
 * is logged and never stops the connection from ending: a tool without an
 * active connection is not offered anyway. Returns how many rows it
 * cleared. A connection that starts or replaces another account uses
 * `clearGoogleAlwaysAllowOrThrow` instead, because there the stored grants
 * must be gone before the new account exists.
 */
export async function clearGoogleAlwaysAllow(
  userId: number,
  logger: LoggerLike,
  db: DbClient = useDb(),
): Promise<number> {
  try {
    return await deleteGoogleAlwaysAllowRows(userId, db)
  } catch (exception) {
    logger.set({
      attributes: {
        google: {
          alwaysAllowCleared: 'failed',
          ...exceptionSummary(exception),
        },
      },
    })

    return 0
  }
}

/**
 * The fail-closed variant for the paths that save a connection (a first
 * connect, a reconnect that is not the active same account, and a different
 * account replacing the old one) and for the last clear of
 * `removeGoogleByoClient`: a failed delete is logged with the error name
 * only and rethrown, so the caller refuses the connect and nothing is saved
 * while an old `allow` could still apply to the new account, and a removal
 * never answers success while an `allow` is left.
 */
export async function clearGoogleAlwaysAllowOrThrow(
  userId: number,
  logger: LoggerLike,
  db: DbClient = useDb(),
): Promise<number> {
  try {
    return await deleteGoogleAlwaysAllowRows(userId, db)
  } catch (exception) {
    logger.set({
      attributes: {
        google: {
          alwaysAllowCleared: 'failed',
          ...exceptionSummary(exception),
        },
      },
    })

    throw exception
  }
}

/**
 * Turns the Always allow of the picked-file Drive tools (list, read, save)
 * back to Needs approval, and nothing else. Called when Besidka's own
 * Google Drive connection ends or changes account (disconnect,
 * `invalid_grant`, a different account replacing it): those tools run on
 * the own client only while both connections are on the same Google
 * account, so a grant given for that pair is not kept for the next one. A
 * failure is logged and never stops the connection from ending; the
 * same-account rule of `resolveGoogleToolClients` still applies.
 */
export async function clearGoogleDriveToolAlwaysAllow(
  userId: number,
  logger: LoggerLike,
  db: DbClient = useDb(),
): Promise<number> {
  try {
    return await deleteGoogleAlwaysAllowRows(
      userId,
      db,
      GOOGLE_PICKED_DRIVE_TOOL_NAMES,
    )
  } catch (exception) {
    logger.set({
      attributes: {
        google: {
          driveToolAlwaysAllowCleared: 'failed',
          ...exceptionSummary(exception),
        },
      },
    })

    return 0
  }
}

/**
 * The fail-closed variant of `clearGoogleDriveToolAlwaysAllow` for every
 * Besidka Drive connect that is not an update of an active connection of
 * the same Google account (a new row, a revoked or `needs_reauth` row, or a
 * different account): a failed delete is logged with the error name only
 * and rethrown, so the connect is refused before anything is saved.
 */
export async function clearGoogleDriveToolAlwaysAllowOrThrow(
  userId: number,
  logger: LoggerLike,
  db: DbClient = useDb(),
): Promise<number> {
  try {
    return await deleteGoogleAlwaysAllowRows(
      userId,
      db,
      GOOGLE_PICKED_DRIVE_TOOL_NAMES,
    )
  } catch (exception) {
    logger.set({
      attributes: {
        google: {
          driveToolAlwaysAllowCleared: 'failed',
          ...exceptionSummary(exception),
        },
      },
    })

    throw exception
  }
}

async function deleteGoogleAlwaysAllowRows(
  userId: number,
  db: DbClient,
  toolNames: readonly string[] = GOOGLE_TOOL_CATALOG.map(tool => tool.name),
): Promise<number> {
  const cleared = await db.delete(schema.besidkaToolPermissions)
    .where(and(
      eq(schema.besidkaToolPermissions.userId, userId),
      eq(schema.besidkaToolPermissions.mode, 'allow'),
      inArray(schema.besidkaToolPermissions.toolName, [...toolNames]),
    ))
    .returning({ id: schema.besidkaToolPermissions.id })

  return cleared.length
}

/**
 * Whether the user has an active connection of the owner's own client, the
 * only one Always allow can ever apply to. The permission route refuses
 * "allow" without it, so a stored grant cannot appear between the clear that
 * a connect runs and the connection it saves.
 */
export async function hasActiveGoogleByoConnection(
  userId: number,
  db: DbClient = useDb(),
): Promise<boolean> {
  const rows = await db.select({ id: schema.googleConnections.id })
    .from(schema.googleConnections)
    .where(and(
      eq(schema.googleConnections.userId, userId),
      eq(schema.googleConnections.clientMode, 'byo'),
      eq(schema.googleConnections.status, 'active'),
    ))
    .limit(1)

  return rows.length > 0
}

function invalidPermission(why: string) {
  return createError({
    message: 'Invalid permission',
    status: 400,
    why,
    fix: 'Pick a listed Google tool or service and a mode it offers',
  })
}

/**
 * Splits the tools a request names into those that take the mode and those
 * that stay as they are. Only Always allow narrows: a tool that cannot be
 * always allowed on the client that runs it (`isGoogleToolAlwaysAllowable`
 * with `clients`, else the catalog client) is left unchanged, while Blocked
 * and Needs approval apply to every tool.
 */
export function partitionGoogleToolsForMode(
  tools: readonly GoogleToolCatalogEntry[],
  mode: GoogleToolPermissionMode,
  clients?: GoogleToolClientOf,
): { applied: GoogleToolCatalogEntry[], unchanged: GoogleToolCatalogEntry[] } {
  if (mode !== 'allow') {
    return { applied: [...tools], unchanged: [] }
  }

  const isAllowable = (tool: GoogleToolCatalogEntry) => {
    return isGoogleToolAlwaysAllowable(tool, clients?.clientOf(tool.name))
  }

  return {
    applied: tools.filter(tool => isAllowable(tool)),
    unchanged: tools.filter(tool => !isAllowable(tool)),
  }
}

export function resolveGoogleTargetTools(
  target: GoogleToolPermissionTarget,
): GoogleToolCatalogEntry[] {
  if ('tool' in target) {
    const tool = GOOGLE_TOOL_CATALOG.find((candidate) => {
      return candidate.name === target.tool
    })

    if (!tool) {
      throw invalidPermission('This is not a Google tool')
    }

    return [tool]
  }

  return GOOGLE_TOOL_CATALOG.filter((tool) => {
    return tool.service === target.service
      && (!('kind' in target) || tool.kind === target.kind)
  })
}

/**
 * Stores one mode for the given Google tools. "ask" is the default and needs
 * no storage, so it deletes any row; "blocked" and "allow" upsert one row
 * per tool, in a single batch. The tools must come from
 * `resolveGoogleTargetTools` (further narrowed to what the user may reach),
 * so a name that is not in the catalog is never written; "allow" is also
 * narrowed here to the tools that can be always allowed on the client that
 * runs them (`clients`, else the catalog client), so no caller can store it
 * for another. Returns how many tools were set.
 */
export async function setGoogleToolPermissions(
  userId: number,
  tools: readonly GoogleToolCatalogEntry[],
  mode: GoogleToolPermissionMode,
  db: DbClient = useDb(),
  clients?: GoogleToolClientOf,
): Promise<number> {
  const storable = partitionGoogleToolsForMode(tools, mode, clients).applied

  if (!storable.length) {
    return 0
  }

  const toolNames = storable.map(tool => tool.name)

  if (mode === 'ask') {
    await db.delete(schema.besidkaToolPermissions)
      .where(and(
        eq(schema.besidkaToolPermissions.userId, userId),
        inArray(schema.besidkaToolPermissions.toolName, toolNames),
      ))

    return storable.length
  }

  const statements = toolNames.map((toolName) => {
    return db.insert(schema.besidkaToolPermissions)
      .values({ userId, toolName, mode })
      .onConflictDoUpdate({
        target: [
          schema.besidkaToolPermissions.userId,
          schema.besidkaToolPermissions.toolName,
        ],
        set: { mode, updatedAt: new Date() },
      })
  })

  await db.batch(statements as [typeof statements[number]])

  return storable.length
}
