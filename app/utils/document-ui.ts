import type { Cell } from '@besidka/doc-renderer/spec'
import { DOCUMENT_ERROR_CODES } from '#shared/utils/documents'
import type {
  DocumentFormat,
  DocumentStats,
} from '#shared/utils/documents'
import { formatFileSize } from '#shared/utils/files'
import { toSafeLocalUrl } from '~/utils/chat-context'

export interface SharedDocumentFile {
  url: string
  name: string
  size: number
  type: string
}

const SPEC_EXPIRED_ERROR_CODE = 'spec_expired'

const UNRECOVERABLE_ERROR_MESSAGES: Record<string, string> = {
  [DOCUMENT_ERROR_CODES.fileDeleted]: 'The document file was deleted.',
  [DOCUMENT_ERROR_CODES.specMissing]:
    'The content of this document is no longer available.',
  [SPEC_EXPIRED_ERROR_CODE]: 'The content of this document has expired.',
}

export function getDocumentErrorCodeMessage(code: string): string | null {
  return UNRECOVERABLE_ERROR_MESSAGES[code] ?? null
}

export function isDocumentErrorRetryable(code: string | null): boolean {
  return !code || !(code in UNRECOVERABLE_ERROR_MESSAGES)
}

export const DOCUMENT_FORMAT_ICONS: Record<DocumentFormat, string> = {
  docx: 'lucide:file-text',
  pptx: 'lucide:presentation',
  xlsx: 'lucide:sheet',
  pdf: 'lucide:file-type',
}

function formatCount(count: number, singular: string): string {
  return `${count.toLocaleString('en-US')} ${singular}${
    count === 1 ? '' : 's'
  }`
}

export function getDocumentStatsLabel(
  format: DocumentFormat,
  stats: DocumentStats | null | undefined,
): string {
  if (!stats) {
    return ''
  }

  if (format === 'pptx' && stats.slides !== null) {
    return formatCount(stats.slides, 'slide')
  }

  if (format === 'xlsx' && stats.sheets !== null) {
    return formatCount(stats.sheets, 'sheet')
  }

  if (stats.pages !== null && (format === 'pdf' || format === 'docx')) {
    return formatCount(stats.pages, 'page')
  }

  return ''
}

/**
 * The stats and size of a document. With `versionsSize`, a document with
 * more than one version shows the newest version's size, the same as its
 * card in the chat, then the size of all versions (BES-576): the Fable
 * check found the Documents page showing 125 KB next to a 68 KB card.
 */
export function getDocumentMetaLabel(
  format: DocumentFormat,
  stats: DocumentStats | null | undefined,
  size: number | null | undefined,
  versionsSize?: number | null,
): string {
  const parts = [getDocumentStatsLabel(format, stats)]

  if (typeof size === 'number' && size > 0) {
    parts.push(formatFileSize(size))
  }

  const versionsSizeLabel = getDocumentVersionsSizeLabel(size, versionsSize)

  if (versionsSizeLabel) {
    parts.push(versionsSizeLabel)
  }

  return parts.filter(Boolean).join(' · ')
}

/**
 * "125.0 KB with all versions" when the versions together weigh more than
 * the newest one, else an empty string (BES-576).
 */
export function getDocumentVersionsSizeLabel(
  size: number | null | undefined,
  versionsSize: number | null | undefined,
): string {
  if (
    typeof versionsSize !== 'number'
    || versionsSize <= 0
    || versionsSize === size
  ) {
    return ''
  }

  return `${formatFileSize(versionsSize)} with all versions`
}

/**
 * Whether a document row stands for more than one version (BES-562): the
 * Documents page and the Files manager list one row per document.
 */
export function hasDocumentVersions(
  versionCount: number | null | undefined,
): versionCount is number {
  return typeof versionCount === 'number' && versionCount > 1
}

export function getDocumentVersionLabel(revision: number): string {
  return `v${revision}`
}

/**
 * The version line on the Documents and artifacts pages: the number of the
 * version shown (`v3`). The count of versions is added only when it differs
 * from that number, which happens once an older version was deleted on its
 * own (`v3 · 2 versions`); otherwise it would repeat the same number.
 */
export function getVersionsLabel(
  currentVersion: number,
  versionCount: number | null | undefined,
): string {
  const label = `v${currentVersion}`

  if (!hasDocumentVersions(versionCount) || versionCount === currentVersion) {
    return label
  }

  return `${label} · ${versionCount} versions`
}

export function getDocumentVersionsLabel(
  revision: number,
  versionCount: number,
): string {
  return getVersionsLabel(revision, versionCount)
}

/**
 * The tooltip on a version label of a row that stands for several versions.
 */
export function getDocumentVersionsTitle(
  versionCount: number,
  options: { sizeCountsAll?: boolean } = { sizeCountsAll: true },
): string {
  return options.sizeCountsAll
    ? `Newest of ${versionCount} versions. Size counts all.`
    : `Newest of ${versionCount} versions.`
}

/**
 * The size a Files manager row shows: a document's row counts the files of
 * all its versions, any other file its own size.
 */
export function getFileDisplaySize(file: {
  size: number
  documentVersionCount?: number | null
  documentVersionsSize?: number | null
}): number {
  if (
    hasDocumentVersions(file.documentVersionCount)
    && typeof file.documentVersionsSize === 'number'
  ) {
    return file.documentVersionsSize
  }

  return file.size
}

export function getDocumentVersionsDeleteNote(
  versionCount: number | null | undefined,
): string | undefined {
  if (!hasDocumentVersions(versionCount)) {
    return undefined
  }

  return `Deletes all ${versionCount} versions of the document.`
}

/**
 * The note on the bulk delete dialog when documents with several versions
 * are among the selected files: every version goes, so it says how many
 * files the delete removes in all.
 */
export function getDocumentVersionsBulkDeleteNote(
  versionCounts: ReadonlyArray<number | null | undefined>,
): string | undefined {
  const documentCount = versionCounts.filter(hasDocumentVersions).length

  if (documentCount === 0) {
    return undefined
  }

  const fileCount = versionCounts.reduce<number>((sum, versionCount) => {
    return sum + (hasDocumentVersions(versionCount) ? versionCount : 1)
  }, 0)
  const documents = documentCount === 1
    ? '1 document has'
    : `${documentCount} documents have`

  return `${documents} older versions, and they go too: `
    + `${fileCount} files in all.`
}

export function getMessageModelId(message: {
  metadata?: unknown
}): string | undefined {
  const metadata = message.metadata

  if (typeof metadata !== 'object' || metadata === null) {
    return undefined
  }

  const usage = (metadata as { usage?: { model?: unknown } }).usage

  return typeof usage?.model === 'string' && usage.model
    ? usage.model
    : undefined
}

export function formatDocumentCell(cell: Cell | undefined): string {
  if (cell === null || cell === undefined) {
    return ''
  }

  if (typeof cell === 'string') {
    return cell
  }

  if (typeof cell === 'number' || typeof cell === 'boolean') {
    return String(cell)
  }

  if ('date' in cell) {
    return cell.date
  }

  if (cell.cached !== undefined) {
    return String(cell.cached)
  }

  return `=${cell.formula}`
}

export function readSharedDocumentFile(
  part: unknown,
): SharedDocumentFile | null {
  if (typeof part !== 'object' || part === null) {
    return null
  }

  const data = (part as { data?: unknown }).data

  if (typeof data !== 'object' || data === null) {
    return null
  }

  const file = (data as { file?: unknown }).file

  if (typeof file !== 'object' || file === null) {
    return null
  }

  const { url, name, size, type } = file as Record<string, unknown>
  const safeUrl = toSafeLocalUrl(typeof url === 'string' ? url : null)

  if (!safeUrl || typeof name !== 'string') {
    return null
  }

  return {
    url: safeUrl,
    name,
    size: typeof size === 'number' ? size : 0,
    type: typeof type === 'string' ? type : '',
  }
}
