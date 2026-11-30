import type { FileUIPart, UIMessage } from 'ai'
import { isHiddenFilePart } from '#shared/utils/files'
import { getDocumentFormatFromMediaType } from '#shared/utils/documents'
import type { DocumentFormat } from '#shared/utils/documents'
import { getSafeFileLinks } from '~/utils/files'
import type { SafeFileLinks } from '~/utils/files'

export interface OfficeOutputFile {
  partIndex: number
  anchorId: string
  filename: string
  format: DocumentFormat
  links: SafeFileLinks
}

const GOOGLE_APP_NAMES: Record<DocumentFormat, string> = {
  xlsx: 'Google Sheets',
  docx: 'Google Docs',
  pptx: 'Google Slides',
  pdf: 'Google Drive',
}

const SANDBOX_LINK = /\[([^\]\n]*)\]\(\s*<?sandbox:([^)\s>]+)>?\s*\)/g

export function getOfficeOutputAppName(format: DocumentFormat): string {
  return GOOGLE_APP_NAMES[format]
}

export function getOfficeOutputAnchorId(
  messageId: string,
  partIndex: number,
): string {
  return `office-output-${messageId}-${partIndex}`
}

export function isOfficeOutputAnchorHref(href: string): boolean {
  return href.startsWith('#office-output-')
}

function readFileName(part: FileUIPart): string {
  if (part.filename) {
    return part.filename
  }

  const filename = (part.providerMetadata?.besidka as { filename?: unknown })
    ?.filename

  return typeof filename === 'string' ? filename : ''
}

function readOfficeOutputFile(
  message: Pick<UIMessage, 'id' | 'role'>,
  part: unknown,
  partIndex: number,
): OfficeOutputFile | null {
  if (message.role !== 'assistant') {
    return null
  }

  const filePart = part as FileUIPart

  if (filePart?.type !== 'file' || isHiddenFilePart(filePart)) {
    return null
  }

  const format = getDocumentFormatFromMediaType(filePart.mediaType)
  const links = format ? getSafeFileLinks(filePart.url) : null

  if (!format || !links) {
    return null
  }

  return {
    partIndex,
    anchorId: getOfficeOutputAnchorId(message.id, partIndex),
    filename: readFileName(filePart) || `file.${format}`,
    format,
    links,
  }
}

/**
 * True when a part of a reply is an Office or PDF file the reply made (Run
 * code saves them as plain `file` parts). On the owner's chat page such a
 * file is an output card after the text instead of a tile above it.
 */
export function isOfficeOutputFilePart(
  message: Pick<UIMessage, 'id' | 'role'>,
  part: unknown,
): boolean {
  return readOfficeOutputFile(message, part, 0) !== null
}

export function getOfficeOutputFiles(
  message: Pick<UIMessage, 'id' | 'role' | 'parts'>,
): OfficeOutputFile[] {
  return message.parts.flatMap((part, partIndex) => {
    const file = readOfficeOutputFile(message, part, partIndex)

    return file ? [file] : []
  })
}

function decodeBaseName(path: string): string {
  const baseName = path.split('/').at(-1) ?? ''

  try {
    return decodeURIComponent(baseName)
  } catch {
    return baseName
  }
}

function findFileByBaseName(
  files: readonly OfficeOutputFile[],
  baseName: string,
): OfficeOutputFile | undefined {
  const lowerBaseName = baseName.toLowerCase()

  return files.find(file => file.filename === baseName)
    ?? files.find(file => file.filename.toLowerCase() === lowerBaseName)
}

/**
 * Models that ran code write links such as `[Download](sandbox:/mnt/data/
 * report.xlsx)`, which lead nowhere outside the provider's sandbox. A link
 * whose file name matches a file card of the same reply points at that card;
 * any other sandbox link becomes its plain label.
 */
export function resolveSandboxFileLinks(
  text: string,
  files: readonly OfficeOutputFile[],
): string {
  if (!text.includes('sandbox:')) {
    return text
  }

  return text.replace(SANDBOX_LINK, (_match, label: string, path: string) => {
    const file = findFileByBaseName(files, decodeBaseName(path))

    return file ? `[${label}](#${file.anchorId})` : label
  })
}
