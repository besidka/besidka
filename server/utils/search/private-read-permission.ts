import { and, eq } from 'drizzle-orm'
import {
  TOOL_PERMISSION_MODES,
} from '#shared/utils/tool-approval-policy'
import type { ToolPermissionMode } from '#shared/utils/tool-approval-policy'
import {
  WEB_SEARCH_PRIVATE_READ_DEFAULT_MODE,
  WEB_SEARCH_PRIVATE_READ_PERMISSION_NAME,
} from '#shared/utils/web-search-permission'
import * as schema from '~~/server/db/schema'

type DbClient = ReturnType<typeof useDb>

function isPermissionMode(value: string): value is ToolPermissionMode {
  return (TOOL_PERMISSION_MODES as readonly string[]).includes(value)
}

/**
 * The user's mode for a web search after a private read of the same message
 * (BES-630), stored as a `besidka_tool_permissions` row under
 * `web_search_after_private_read` (no migration; the account purge and the
 * restore reset of "allow" already cover the table). No row is the default
 * "ask"; an unknown value reads as Blocked.
 */
export async function loadWebSearchPrivateReadMode(
  userId: number,
  db: DbClient = useDb(),
): Promise<ToolPermissionMode> {
  const [row] = await db.select({ mode: schema.besidkaToolPermissions.mode })
    .from(schema.besidkaToolPermissions)
    .where(and(
      eq(schema.besidkaToolPermissions.userId, userId),
      eq(
        schema.besidkaToolPermissions.toolName,
        WEB_SEARCH_PRIVATE_READ_PERMISSION_NAME,
      ),
    ))
    .limit(1)

  if (!row) {
    return WEB_SEARCH_PRIVATE_READ_DEFAULT_MODE
  }

  return isPermissionMode(row.mode) ? row.mode : 'blocked'
}

export async function setWebSearchPrivateReadMode(
  userId: number,
  mode: ToolPermissionMode,
  db: DbClient = useDb(),
): Promise<void> {
  await db.insert(schema.besidkaToolPermissions)
    .values({
      userId,
      toolName: WEB_SEARCH_PRIVATE_READ_PERMISSION_NAME,
      mode,
    })
    .onConflictDoUpdate({
      target: [
        schema.besidkaToolPermissions.userId,
        schema.besidkaToolPermissions.toolName,
      ],
      set: { mode, updatedAt: new Date() },
    })
}
