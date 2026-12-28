import type { FileUIPart, UIMessage } from 'ai'
import type { H3Event } from 'h3'
import {
  HIDDEN_FILE_MEDIA_TYPE,
  isGeneratedFilePart,
  markUrlAsGeneratedFile,
  isEditedFileUrl,
  markUrlAsEditedFile,
} from '#shared/utils/files'
import { DRIVE_FILE_PART_TYPE } from '#shared/utils/google-drive'
import { SHARE_FILE_TOKEN_TTL_SECONDS } from '~~/server/utils/chats/share'
import {
  extractStorageKeyFromFileUrl,
  getOwnedFilesByStorageKeys,
} from '~~/server/utils/files/file-governance'
import { createFileAccessToken } from '~~/server/utils/files/file-share-access'

export function stripFileParts<
  TMessage extends { parts: UIMessage['parts'] },
>(messages: TMessage[]): TMessage[] {
  return messages.map((message) => {
    return {
      ...message,
      parts: message.parts.filter((part) => {
        return part.type !== 'file' && part.type !== DRIVE_FILE_PART_TYPE
      }),
    }
  })
}

/**
 * A share that hides files hides the Google Drive reference of a file too,
 * so not even its name reaches a visitor.
 */
export function hideFileParts<
  TMessage extends { parts: UIMessage['parts'] },
>(messages: TMessage[]): TMessage[] {
  return messages.map((message) => {
    return {
      ...message,
      parts: message.parts
        .filter(part => part.type !== DRIVE_FILE_PART_TYPE)
        .map((part) => {
          if (part.type !== 'file') {
            return part
          }

          return buildHiddenFilePart()
        }),
    }
  })
}

function buildHiddenFilePart(): FileUIPart {
  return {
    type: 'file',
    mediaType: HIDDEN_FILE_MEDIA_TYPE,
    filename: undefined,
    url: '',
  }
}

export async function rewriteShareFileParts<
  TMessage extends { parts: UIMessage['parts'] },
>(
  messages: TMessage[],
  shareId: string,
  event: H3Event = useEvent(),
): Promise<TMessage[]> {
  const hasFileParts = messages.some((message) => {
    return message.parts.some((part) => {
      return part.type === 'file'
    })
  })

  const storageKeyToFileId = hasFileParts
    ? await buildGrantedStorageKeyToFileIdMap(shareId)
    : new Map<string, string>()
  const tokensByFileId = new Map<string, string>()
  const rewrittenMessages: TMessage[] = []

  for (const message of messages) {
    const rewrittenParts: UIMessage['parts'] = []

    for (const part of message.parts) {
      if (part.type !== 'file') {
        rewrittenParts.push(part)
        continue
      }

      const rewrittenPart = await rewriteFilePart(
        part,
        storageKeyToFileId,
        tokensByFileId,
        shareId,
        event,
      )

      if (rewrittenPart) {
        rewrittenParts.push(rewrittenPart)
      }
    }

    rewrittenMessages.push({
      ...message,
      parts: rewrittenParts,
    })
  }

  return rewrittenMessages
}

/**
 * `openStorageKeys` are the files of a chat shared inside an organization
 * (BES-825). The session of the reader opens them, so they need no token.
 */
export async function rewriteBranchedChatFileParts<
  TMessage extends { parts: UIMessage['parts'] },
>(
  messages: TMessage[],
  ownerUserId: number,
  shareId: string | null,
  openStorageKeys: ReadonlySet<string> = new Set(),
  event: H3Event = useEvent(),
): Promise<TMessage[]> {
  const storageKeys = collectFileStorageKeys(messages)
  const ownedFiles = await getOwnedFilesByStorageKeys(ownerUserId, storageKeys)
  const grantedStorageKeyToFileId = shareId && storageKeys.length > 0
    ? await buildGrantedStorageKeyToFileIdMap(shareId)
    : new Map<string, string>()
  const tokensByFileId = new Map<string, string>()
  const rewrittenMessages: TMessage[] = []

  for (const message of messages) {
    const rewrittenParts: UIMessage['parts'] = []

    for (const part of message.parts) {
      if (part.type !== 'file') {
        rewrittenParts.push(part)
        continue
      }

      const storageKey = extractStorageKeyFromFileUrl(part.url)

      if (!storageKey) {
        continue
      }

      if (ownedFiles.has(storageKey) || openStorageKeys.has(storageKey)) {
        rewrittenParts.push({
          ...part,
          url: buildOwnedFileUrl(part.url, storageKey),
        })
        continue
      }

      const fileId = grantedStorageKeyToFileId.get(storageKey)

      if (fileId && shareId) {
        rewrittenParts.push(await tokenizeFilePart(
          part,
          storageKey,
          fileId,
          tokensByFileId,
          shareId,
          event,
        ))
      }
    }

    rewrittenMessages.push({
      ...message,
      parts: rewrittenParts,
    })
  }

  return rewrittenMessages
}

function collectFileStorageKeys<
  TMessage extends { parts: UIMessage['parts'] },
>(messages: TMessage[]): string[] {
  const storageKeys = new Set<string>()

  for (const message of messages) {
    for (const part of message.parts) {
      if (part.type !== 'file') {
        continue
      }

      const storageKey = extractStorageKeyFromFileUrl(part.url)

      if (storageKey) {
        storageKeys.add(storageKey)
      }
    }
  }

  return Array.from(storageKeys)
}

async function rewriteFilePart(
  part: FileUIPart,
  storageKeyToFileId: Map<string, string>,
  tokensByFileId: Map<string, string>,
  shareId: string,
  event: H3Event,
): Promise<FileUIPart | null> {
  const storageKey = extractStorageKeyFromFileUrl(part.url)

  if (!storageKey) {
    return null
  }

  const fileId = storageKeyToFileId.get(storageKey)

  if (!fileId) {
    return null
  }

  return tokenizeFilePart(
    part,
    storageKey,
    fileId,
    tokensByFileId,
    shareId,
    event,
  )
}

async function tokenizeFilePart(
  part: FileUIPart,
  storageKey: string,
  fileId: string,
  tokensByFileId: Map<string, string>,
  shareId: string,
  event: H3Event,
): Promise<FileUIPart> {
  const existingToken = tokensByFileId.get(fileId)
  const token = existingToken ?? await createFileAccessToken(
    {
      shareId,
      fileId,
      expiresInSeconds: SHARE_FILE_TOKEN_TTL_SECONDS,
    },
    event,
  )

  tokensByFileId.set(fileId, token)

  return {
    ...part,
    url: buildTokenizedFileUrl(part.url, storageKey, token),
  }
}

export function buildOwnedFileUrl(
  sourceUrl: string,
  storageKey: string,
): string {
  const canonicalUrl = `/files/${storageKey}`

  if (!isGeneratedFilePart({ type: 'file', url: sourceUrl })) {
    return canonicalUrl
  }

  const generatedUrl = markUrlAsGeneratedFile(canonicalUrl)

  return isEditedFileUrl(sourceUrl)
    ? markUrlAsEditedFile(generatedUrl)
    : generatedUrl
}

function buildTokenizedFileUrl(
  sourceUrl: string,
  storageKey: string,
  token: string,
): string {
  try {
    const source = new URL(sourceUrl, 'https://besidka.local')
    const target = new URL(`/files/${storageKey}`, 'https://besidka.local')

    target.search = source.search
    target.hash = source.hash
    target.searchParams.set('token', token)

    return `${target.pathname}${target.search}${target.hash}`
  } catch {
    return `/files/${storageKey}?token=${encodeURIComponent(token)}`
  }
}

async function buildGrantedStorageKeyToFileIdMap(
  shareId: string,
): Promise<Map<string, string>> {
  const grants = await useDb().query.chatShareFiles.findMany({
    where: { chatShareId: shareId },
    columns: {
      fileId: true,
    },
    with: {
      file: {
        columns: {
          storageKey: true,
        },
      },
    },
  })

  const storageKeyToFileId = new Map<string, string>()

  for (const grant of grants) {
    storageKeyToFileId.set(grant.file.storageKey, grant.fileId)
  }

  return storageKeyToFileId
}
