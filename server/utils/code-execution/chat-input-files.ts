import { and, eq, inArray, or } from 'drizzle-orm'
import { CODE_EXECUTION_MAX_INPUT_FILES } from '#shared/utils/code-execution'
import { RUN_CODE_REQUEST_TOOL_PART_TYPE } from '#shared/utils/run-code-request'
import * as schema from '~~/server/db/schema'
import { decodePublicId } from '~~/server/utils/custom-db-types'
import { extractStorageKeyFromFileUrl } from '~~/server/utils/files/file-governance'
import { isGoogleContentFile } from '~~/server/utils/google/data-guard'
import { isInReachableSpace } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

const SAFE_FILE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/

/**
 * How many of the newest file parts and messages a send looks at for the
 * files Run code gets when the user turned it on by hand. Keeps the lookup
 * inside D1's bound parameter limit.
 */
export const RECENT_CHAT_FILE_CANDIDATES = 30

export interface ChatMessageLike {
  id: string | number
  role?: string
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

const CHAT_INPUT_FILE_COLUMNS = {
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
}

interface ChatInputFileRow {
  id: string
  name: string
  storageKey: string
  type: string
  size: number
  source: string
  expiresAt: Date | null
  originMessageId: number | null
  externalSource: string | null
  googleDerivedAt: Date | null
}

/**
 * Keeps the rows Run code may take: files of this chat (a `file` part of
 * one of its messages points at the file, or one of its messages made it)
 * that are not a connector image, a Google copy, a file with the derived
 * mark or past their expiry.
 */
function filterChatInputFileRows(
  rows: readonly ChatInputFileRow[],
  messages: readonly ChatMessageLike[],
  now: Date | undefined,
): ChatInputFile[] {
  const chatStorageKeys = collectChatFileStorageKeys(messages)
  const chatMessageIds = new Set(messages.flatMap((message) => {
    const rowId = toMessageRowId(message.id)

    return rowId === null ? [] : [rowId]
  }))
  const nowMs = (now ?? new Date()).getTime()

  return rows.flatMap((row) => {
    const belongsToChat = chatStorageKeys.has(row.storageKey)
      || (row.originMessageId !== null
        && chatMessageIds.has(row.originMessageId))

    if (
      !belongsToChat
      || row.source === 'connector'
      || isGoogleContentFile(row)
      || (row.expiresAt && row.expiresAt.getTime() <= nowMs)
    ) {
      return []
    }

    return [{
      id: row.id,
      name: row.name,
      storageKey: row.storageKey,
      mediaType: row.type,
      size: row.size,
    }]
  })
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

  const rows = await input.db.select(CHAT_INPUT_FILE_COLUMNS)
    .from(schema.files)
    .where(and(
      eq(schema.files.userId, input.userId),
      isInReachableSpace(schema.files),
      inArray(schema.files.id, decodableIds),
    ))
  const byId = new Map<string, ChatInputFile>()

  for (const file of filterChatInputFileRows(rows, input.messages, input.now)) {
    byId.set(file.id, file)
  }

  return {
    files: requestedIds.flatMap((fileId) => {
      const file = byId.get(fileId)

      return file ? [file] : []
    }),
    notFoundIds: requestedIds.filter(fileId => !byId.has(fileId)),
  }
}

/**
 * The files of this chat that Run code gets when the user turned it on by
 * hand and no `request_run_code` call named any (BES-560): what the user
 * attached, newest first, then the files the replies made (images, Run code
 * outputs, documents), newest first. Only the newest
 * `RECENT_CHAT_FILE_CANDIDATES` file parts and messages are looked at, and
 * the same rules as `resolveChatInputFiles` keep out other users' files,
 * connector images, Google content and expired files. The caller fits the
 * list to the sandbox caps.
 */
export async function resolveRecentChatInputFiles(input: {
  db: DbClient
  userId: number
  messages: readonly ChatMessageLike[]
  now?: Date
}): Promise<ChatInputFile[]> {
  const rankByStorageKey = new Map<string, number>()
  const rankByMessageRowId = new Map<number, number>()
  let order = 0

  for (const message of [...input.messages].reverse()) {
    order += 1

    const rowId = toMessageRowId(message.id)

    if (
      rowId !== null
      && rowId > 0
      && rankByMessageRowId.size < RECENT_CHAT_FILE_CANDIDATES
    ) {
      rankByMessageRowId.set(rowId, order)
    }

    if (!Array.isArray(message.parts)) {
      continue
    }

    const isUserMessage = message.role === 'user'

    for (const part of message.parts) {
      const record = readRecord(part)

      if (
        record?.type !== 'file'
        || typeof record.url !== 'string'
        || rankByStorageKey.size >= RECENT_CHAT_FILE_CANDIDATES
      ) {
        continue
      }

      const storageKey = extractStorageKeyFromFileUrl(record.url)

      if (storageKey && !rankByStorageKey.has(storageKey)) {
        rankByStorageKey.set(
          storageKey,
          isUserMessage ? order : order + input.messages.length,
        )
      }
    }
  }

  const storageKeys = [...rankByStorageKey.keys()]
  const messageRowIds = [...rankByMessageRowId.keys()]

  if (storageKeys.length === 0 && messageRowIds.length === 0) {
    return []
  }

  const matchesChat = storageKeys.length > 0 && messageRowIds.length > 0
    ? or(
      inArray(schema.files.storageKey, storageKeys),
      inArray(schema.files.originMessageId, messageRowIds),
    )
    : storageKeys.length > 0
      ? inArray(schema.files.storageKey, storageKeys)
      : inArray(schema.files.originMessageId, messageRowIds)
  const rows = await input.db.select(CHAT_INPUT_FILE_COLUMNS)
    .from(schema.files)
    .where(and(
      eq(schema.files.userId, input.userId),
      isInReachableSpace(schema.files),
      matchesChat,
    ))
  const files = filterChatInputFileRows(rows, input.messages, input.now)
  const rankOf = (file: ChatInputFile, row: ChatInputFileRow | undefined) => {
    const partRank = rankByStorageKey.get(file.storageKey)

    if (partRank !== undefined) {
      return partRank
    }

    const messageRank = row?.originMessageId === null || !row
      ? undefined
      : rankByMessageRowId.get(row.originMessageId)

    return (messageRank ?? Number.MAX_SAFE_INTEGER) + input.messages.length
  }
  const rowsById = new Map(rows.map(row => [row.id, row]))

  return files
    .map((file) => {
      return { file, rank: rankOf(file, rowsById.get(file.id)) }
    })
    .sort((first, second) => first.rank - second.rank)
    .map(entry => entry.file)
}
