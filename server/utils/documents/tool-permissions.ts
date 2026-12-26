import { and, eq, inArray } from 'drizzle-orm'
import {
  DOCUMENT_PERMISSION_DEFAULT,
  DOCUMENT_PERMISSION_NAMES,
  DOCUMENT_PERMISSION_TITLES,
  getDocumentPermissionName,
  isDocumentPermissionName,
} from '#shared/utils/document-tool-permissions'
import type {
  DocumentPermission,
  DocumentPermissionName,
  DocumentPermissions,
} from '#shared/utils/document-tool-permissions'
import { TOOL_PERMISSION_MODES } from '#shared/utils/tool-approval-policy'
import type { ToolPermissionMode } from '#shared/utils/tool-approval-policy'
import * as schema from '~~/server/db/schema'

type DbClient = ReturnType<typeof useDb>

export interface DocumentPermissionEntry extends DocumentPermission {
  name: DocumentPermissionName
  title: string
}

function isPermissionMode(value: string): value is ToolPermissionMode {
  return (TOOL_PERMISSION_MODES as readonly string[]).includes(value)
}

export function createDefaultDocumentPermissions(): DocumentPermissions {
  return {
    native__read_documents: { ...DOCUMENT_PERMISSION_DEFAULT },
    native__write_documents: { ...DOCUMENT_PERMISSION_DEFAULT },
    native__write_artifacts: { ...DOCUMENT_PERMISSION_DEFAULT },
  }
}

/**
 * The user's settings for the document and artifact tools of a chat
 * (BES-556). No row is the default. A row whose mode is not a known value
 * reads as Blocked: an unreadable setting must not let a tool run.
 */
export async function loadDocumentPermissions(
  userId: number,
  db: DbClient = useDb(),
): Promise<DocumentPermissions> {
  const rows = await db.select({
    toolName: schema.besidkaToolPermissions.toolName,
    mode: schema.besidkaToolPermissions.mode,
  })
    .from(schema.besidkaToolPermissions)
    .where(and(
      eq(schema.besidkaToolPermissions.userId, userId),
      inArray(
        schema.besidkaToolPermissions.toolName,
        [...DOCUMENT_PERMISSION_NAMES],
      ),
    ))
  const permissions = createDefaultDocumentPermissions()

  for (const row of rows) {
    if (isDocumentPermissionName(row.toolName)) {
      permissions[row.toolName] = {
        mode: isPermissionMode(row.mode) ? row.mode : 'blocked',
        isDefault: false,
      }
    }
  }

  return permissions
}

export async function listDocumentPermissions(
  userId: number,
  db: DbClient = useDb(),
): Promise<DocumentPermissionEntry[]> {
  const permissions = await loadDocumentPermissions(userId, db)

  return DOCUMENT_PERMISSION_NAMES.map((name) => {
    return {
      name,
      title: DOCUMENT_PERMISSION_TITLES[name],
      ...permissions[name],
    }
  })
}

export async function setDocumentPermission(
  userId: number,
  name: DocumentPermissionName,
  mode: ToolPermissionMode,
  db: DbClient = useDb(),
): Promise<void> {
  await db.insert(schema.besidkaToolPermissions)
    .values({ userId, toolName: name, mode })
    .onConflictDoUpdate({
      target: [
        schema.besidkaToolPermissions.userId,
        schema.besidkaToolPermissions.toolName,
      ],
      set: { mode, updatedAt: new Date() },
    })
}

export function listBlockedDocumentPermissions(
  permissions: DocumentPermissions,
): DocumentPermissionName[] {
  return DOCUMENT_PERMISSION_NAMES.filter((name) => {
    return permissions[name].mode === 'blocked'
  })
}

/**
 * The setting of one chat tool. A tool of the group with no loaded settings
 * keeps the default; a tool outside the group has none.
 */
export function getDocumentPermissionOfTool(
  toolName: string,
  permissions: DocumentPermissions,
): DocumentPermission | null {
  const name = getDocumentPermissionName(toolName)

  return name ? permissions[name] : null
}
