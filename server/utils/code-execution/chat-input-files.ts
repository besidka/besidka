import { and, eq, inArray } from 'drizzle-orm'
import { CODE_EXECUTION_MAX_INPUT_FILES } from '#shared/utils/code-execution'
import { RUN_CODE_REQUEST_TOOL_PART_TYPE } from '#shared/utils/run-code-request'
import * as schema from '~~/server/db/schema'
import { decodePublicId } from '~~/server/utils/custom-db-types'
import { extractStorageKeyFromFileUrl } from '~~/server/utils/files/file-governance'
import { isGoogleContentFile } from '~~/server/utils/google/data-guard'

type DbClient = ReturnType<typeof useDb>

const SAFE_FILE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

export interface ChatMessageLike {
  id: string | number
  parts: unknown
}

export interface ChatInputFile {
  id: string
  name: string
  storageKey: string
  mediaType: string
  size: number
}

export interface ChatInputFilesResult {
  files: ChatInputFile[]
  notFoundIds: string[]
}

function isDecodableFileId(fileId: string): boolean {
  if (!SAFE_FILE_ID_PATTERN.test(fileId)) {
    return false
  }

  try {
    const decoded = decodePublicId(fileId)

    return Number.isFinite(decoded) && decoded > 0
  } catch {
    return false
  }
}

function toMessageRowId(id: string | number): number | null {
  if (typeof id === 'number') {
    return Number.isFinite(id) ? id : null
  }

  try {
    const decoded = decodePublicId(id)

    return Number.isFinite(decoded) ? decoded : null
  } catch {
    return null
  }
}

function readRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

/**
 * The file ids a model named in the `request_run_code` calls of a reply
 * that turned Run code on, in call order, without duplicates and at most
 * `CODE_EXECUTION_MAX_INPUT_FILES`. Read from the stored parts, so the
 * continuation that runs the code uses exactly what the approval card
 * showed.
 */
export function readRunCodeRequestFileIds(
  parts: readonly unknown[],
): string[] {
  const fileIds: string[] = []

  for (const part of parts) {
    const record = readRecord(part)

    if (
      record?.type !== RUN_CODE_REQUEST_TOOL_PART_TYPE
      || record.state !== 'output-available'
      || readRecord(record.output)?.status !== 'on'
    ) {
      continue
    }

    const requested = readRecord(record.input)?.fileIds

    if (!Array.isArray(requested)) {
      continue
    }

    for (const fileId of requested) {
      if (
        typeof fileId === 'string'
        && !fileIds.includes(fileId)
        && fileIds.length < CODE_EXECUTION_MAX_INPUT_FILES
      ) {
        fileIds.push(fileId)
      }
    }
  }

  return fileIds
}

/**
 * The storage keys every `file` part of the chat points at: attachments of
 * the user, images a model generated and files Run code saved.
 */
export function collectChatFileStorageKeys(
  messages: readonly ChatMessageLike[],
): Set<string> {
  const storageKeys = new Set<string>()

  for (const message of messages) {
    if (!Array.isArray(message.parts)) {
      continue
    }

    for (const part of message.parts) {
      const record = readRecord(part)

      if (record?.type !== 'file' || typeof record.url !== 'string') {
        continue
      }

      const storageKey = extractStorageKeyFromFileUrl(record.url)

      if (storageKey) {
        storageKeys.add(storageKey)
      }
    }
  }

  return storageKeys
}

/**
 * Looks up files a model asked to hand to Run code (BES-560). Only files of
 * `userId` that belong to this chat count: a `file` part of one of its
 * messages points at the file, or one of its messages made it (a document
 * render, a Run code output; a message id is its public id, decoded to
 * the row id `files.origin_message_id` holds). A Google copy or a file with
 * the derived mark is never handed to the sandbox, nor is an image a
 * connector returned or a file past its expiry. Everything else is reported
 * as not found, so a model cannot tell another user's file from one that
 * does not exist.
 */
export async function resolveChatInputFiles(input: {
  db: DbClient
  userId: number
  messages: readonly ChatMessageLike[]
  fileIds: readonly string[]
  now?: Date
}): Promise<ChatInputFilesResult> {
  const requestedIds = [...new Set(input.fileIds)]
    .slice(0, CODE_EXECUTION_MAX_INPUT_FILES)
  const decodableIds = requestedIds.filter(isDecodableFileId)

  if (decodableIds.length === 0) {
    return { files: [], notFoundIds: requestedIds }
  }

  const rows = await input.db.select({
    id: schema.files.id,
    name: schema.files.name,
    storageKey: schema.files.storageKey,
    type: schema.files.type,
    size: schema.files.size,
    source: schema.files.source,
    expiresAt: schema.files.expiresAt,
    originMessageId: schema.files.originMessageId,
    externalSource: schema.files.externalSource,
    googleDerivedAt: schema.files.googleDerivedAt,
  })
    .from(schema.files)
    .where(and(
      eq(schema.files.userId, input.userId),
      inArray(schema.files.id, decodableIds),
    ))
  const chatStorageKeys = collectChatFileStorageKeys(input.messages)
  const chatMessageIds = new Set(input.messages.flatMap((message) => {
    const rowId = toMessageRowId(message.id)

    return rowId === null ? [] : [rowId]
  }))
  const now = (input.now ?? new Date()).getTime()
  const byId = new Map<string, ChatInputFile>()

  for (const row of rows) {
    const belongsToChat = chatStorageKeys.has(row.storageKey)
      || (row.originMessageId !== null
        && chatMessageIds.has(row.originMessageId))

    if (
      !belongsToChat
      || row.source === 'connector'
      || isGoogleContentFile(row)
      || (row.expiresAt && row.expiresAt.getTime() <= now)
    ) {
      continue
    }

    byId.set(row.id, {
      id: row.id,
      name: row.name,
      storageKey: row.storageKey,
      mediaType: row.type,
      size: row.size,
    })
  }

  return {
    files: requestedIds.flatMap((fileId) => {
      const file = byId.get(fileId)

      return file ? [file] : []
    }),
    notFoundIds: requestedIds.filter(fileId => !byId.has(fileId)),
  }
}
