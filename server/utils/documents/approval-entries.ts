import {
  DOCUMENT_READ_TOOL_NAME,
  DOCUMENT_TOOL_NAME,
} from '#shared/utils/documents'
import {
  DOCUMENT_PERMISSION_TOOL_NAMES,
  getDocumentPermissionName,
} from '#shared/utils/document-tool-permissions'
import type {
  DocumentPermissionName,
  DocumentPermissions,
} from '#shared/utils/document-tool-permissions'
import {
  CREATE_ARTIFACT_TOOL_NAME,
  UPDATE_ARTIFACT_TOOL_NAME,
} from '~~/server/utils/artifacts/message-parts'
import {
  decodeArtifactId,
  findOwnedArtifact,
} from '~~/server/utils/artifacts/store'
import { getChatScopedDocument } from '~~/server/utils/documents/revisions'
import { getDocumentPermissionOfTool } from '~~/server/utils/documents/tool-permissions'
import { buildNativeApprovalEntry } from '~~/server/utils/tool-approval/send'
import type { SendToolEntry } from '~~/server/utils/tool-approval/send'

type DbClient = ReturnType<typeof useDb>

const TITLED_TOOL_NAMES: ReadonlySet<string> = new Set([
  DOCUMENT_TOOL_NAME,
  CREATE_ARTIFACT_TOOL_NAME,
  UPDATE_ARTIFACT_TOOL_NAME,
])

function readText(input: unknown, key: string): string {
  if (typeof input !== 'object' || input === null) {
    return ''
  }

  const value = (input as Record<string, unknown>)[key]

  return typeof value === 'string' ? value.trim() : ''
}

/**
 * The approval entries of the document and artifact tools of one send
 * (BES-556), each with the user's setting. The card names the document or
 * artifact: a write shows the title it is about to store, a read or an
 * artifact update without a new title looks up the stored one. A Blocked
 * tool is not offered to the model; its entry only lets an approval given
 * before the Block answer "blocked" instead of "no longer available".
 */
export function buildDocumentApprovalEntries(input: {
  db: DbClient
  userId: number
  chatId: string
  permissions: DocumentPermissions
  offeredToolNames: readonly string[]
}): Map<string, SendToolEntry> {
  async function describeDocument(toolInput: unknown) {
    const documentId = readText(toolInput, 'documentId')
    const document = documentId
      ? await getChatScopedDocument(input.db, {
        userId: input.userId,
        chatId: input.chatId,
        documentId,
      })
      : null

    return document?.title ? `Title: ${document.title}` : null
  }

  async function describeArtifact(toolInput: unknown) {
    const artifactId = decodeArtifactId(readText(toolInput, 'artifactId'))

    if (readText(toolInput, 'title') || artifactId === null) {
      return null
    }

    const artifact = await findOwnedArtifact(
      input.db,
      input.userId,
      artifactId,
    )

    return artifact?.title ? `Title: ${artifact.title}` : null
  }

  const registered = DOCUMENT_PERMISSION_TOOL_NAMES.filter((toolName) => {
    return input.offeredToolNames.includes(toolName)
      || getDocumentPermissionOfTool(toolName, input.permissions)
        ?.mode === 'blocked'
  })

  return new Map(registered.map((toolName) => {
    const entry = buildNativeApprovalEntry(
      toolName,
      getDocumentPermissionOfTool(toolName, input.permissions) ?? undefined,
    )

    if (TITLED_TOOL_NAMES.has(toolName)) {
      entry.summarize = (toolInput) => {
        const title = readText(toolInput, 'title')

        return title ? `Title: ${title}` : ''
      }
    }

    if (toolName === DOCUMENT_READ_TOOL_NAME) {
      entry.describe = describeDocument
    }

    if (toolName === UPDATE_ARTIFACT_TOOL_NAME) {
      entry.describe = describeArtifact
    }

    return [toolName, entry]
  }))
}

/**
 * Applies an "Always allow" given on a card to the tools of the running send
 * that share the setting, so the rest of the reply does not ask again.
 */
export function allowDocumentToolsInSend(
  entries: ReadonlyMap<string, SendToolEntry>,
  permissionName: DocumentPermissionName,
): void {
  for (const [toolName, entry] of entries) {
    if (
      entry.descriptor.family === 'native'
      && getDocumentPermissionName(toolName) === permissionName
    ) {
      entry.permissionMode = 'allow'
      entry.isPermissionDefault = false
    }
  }
}
