import type { FileUIPart, UIMessage } from 'ai'
import { isHiddenFilePart } from '#shared/utils/files'
import { getDocumentFormatFromMediaType } from '#shared/utils/documents'
import type { DocumentFormat } from '#shared/utils/documents'
import { isOfficeFormat } from '#shared/utils/office-files'
import type { OfficeFormat } from '#shared/utils/office-files'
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

const SANDBOX_TARGET = '(?:sandbox:|(?=/(?:files/output|mnt/data)/))'
const SANDBOX_LINK = new RegExp(
  `(!?)\\[([^\\]\\n]*)\\]\\(\\s*(?:<${SANDBOX_TARGET}([^>\\n]+)>`
  + `|${SANDBOX_TARGET}([^)\\s>]+))\\s*\\)|<sandbox:([^>\\n]+)>`,
  'g',
)
const SANDBOX_REFERENCE = /sandbox:|\]\(\s*<?\/(?:files\/output|mnt\/data)\//
const FENCE_LINE = /^ {0,3}(`{3,}|~{3,})(.*)$/
const INLINE_CODE_SPAN = /(`+)(?:(?!\1)[^\n]|\n(?!\n))*?\1/g

export function getOfficeOutputAppName(format: DocumentFormat): string {
  return GOOGLE_APP_NAMES[format]
}

/**
 * The Office format a "Save as Google Doc, Sheet or Slides" action converts,
 * or null for a PDF (and an unknown format), which Drive keeps as it is.
 */
export function getDriveConvertFormat(
  format: DocumentFormat | null | undefined,
): OfficeFormat | null {
  return format && isOfficeFormat(format) ? format : null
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

interface CachedOfficeOutputFiles {
  messageId: string
  role: UIMessage['role']
  partCount: number
  files: OfficeOutputFile[]
}

const officeOutputFilesByParts = new WeakMap<
  object,
  CachedOfficeOutputFiles
>()

/**
 * The Office and PDF files of a reply, read once per parts array and part
 * count: a streamed text chunk changes neither, so the cards and the link
 * rewriting do not rescan the parts on every chunk.
 */
export function getOfficeOutputFiles(
  message: Pick<UIMessage, 'id' | 'role' | 'parts'>,
): OfficeOutputFile[] {
  const cached = officeOutputFilesByParts.get(message.parts)

  if (
    cached
    && cached.messageId === message.id
    && cached.role === message.role
    && cached.partCount === message.parts.length
  ) {
    return cached.files
  }

  const files = message.parts.flatMap((part, partIndex) => {
    const file = readOfficeOutputFile(message, part, partIndex)

    return file ? [file] : []
  })

  officeOutputFilesByParts.set(message.parts, {
    messageId: message.id,
    role: message.role,
    partCount: message.parts.length,
    files,
  })

  return files
}

function decodeBaseName(path: string): string {
  const baseName = path.split('/').at(-1) ?? ''

  try {
    return decodeURIComponent(baseName).normalize('NFC')
  } catch {
    return baseName.normalize('NFC')
  }
}

function findFilesByBaseName(
  files: readonly OfficeOutputFile[],
  baseName: string,
): OfficeOutputFile[] {
  const lowerBaseName = baseName.toLowerCase()
  const exactMatches = files.filter((file) => {
    return file.filename.normalize('NFC') === baseName
  })

  if (exactMatches.length) {
    return exactMatches
  }

  return files.filter((file) => {
    return file.filename.normalize('NFC').toLowerCase() === lowerBaseName
  })
}

function splitOutsideCode(text: string): { text: string, isCode: boolean }[] {
  const segments: { text: string, isCode: boolean }[] = []
  let proseLines: string[] = []
  let fence: { marker: string, length: number } | null = null
  let codeLines: string[] = []

  function flushProse() {
    if (!proseLines.length) {
      return
    }

    const prose = proseLines.join('')
    let lastIndex = 0

    for (const match of prose.matchAll(INLINE_CODE_SPAN)) {
      segments.push({
        text: prose.slice(lastIndex, match.index),
        isCode: false,
      })
      segments.push({ text: match[0], isCode: true })
      lastIndex = match.index + match[0].length
    }

    segments.push({ text: prose.slice(lastIndex), isCode: false })
    proseLines = []
  }

  for (const line of text.split(/(?<=\n)/)) {
    const opening = FENCE_LINE.exec(line.replace(/\r?\n$/, ''))

    if (fence) {
      codeLines.push(line)

      const isClosing = !!opening
        && opening[1]!.startsWith(fence.marker)
        && opening[1]!.length >= fence.length
        && !opening[2]!.trim()

      if (isClosing) {
        segments.push({ text: codeLines.join(''), isCode: true })
        codeLines = []
        fence = null
      }

      continue
    }

    if (opening) {
      flushProse()
      fence = { marker: opening[1]![0]!, length: opening[1]!.length }
      codeLines = [line]

      continue
    }

    proseLines.push(line)
  }

  if (fence) {
    segments.push({ text: codeLines.join(''), isCode: true })
  }

  flushProse()

  return segments
}

/**
 * A sandbox link: `sandbox:` (OpenAI) or a bare sandbox path as a link
 * target, `/files/output/` (Anthropic's `$OUTPUT_DIR`) or `/mnt/data/`.
 * None of them is a Besidka URL; real files are `/files/<storageKey>`.
 */
export function hasSandboxReference(text: string): boolean {
  return SANDBOX_REFERENCE.test(text)
}

function rewriteSandboxLinks(
  text: string,
  files: readonly OfficeOutputFile[],
  usageByName: Map<string, number>,
): string {
  return splitOutsideCode(text).map((segment) => {
    if (segment.isCode || !hasSandboxReference(segment.text)) {
      return segment.text
    }

    return segment.text.replace(SANDBOX_LINK, (...groups: string[]) => {
      const label = groups[2] ?? ''
      const path = groups[3] ?? groups[4] ?? groups[5] ?? ''
      const baseName = decodeBaseName(path)
      const candidates = findFilesByBaseName(files, baseName)
      const usage = usageByName.get(baseName.toLowerCase()) ?? 0
      const file = candidates[Math.min(usage, candidates.length - 1)]

      usageByName.set(baseName.toLowerCase(), usage + 1)

      const text = groups[0]!.startsWith('<') ? baseName : label

      return file ? `[${text}](#${file.anchorId})` : text
    })
  }).join('')
}

/**
 * Models that ran code write links such as `[Download](sandbox:/mnt/data/
 * report.xlsx)` or `[PDF](/files/output/report.pdf)`, which lead nowhere
 * outside the provider's sandbox. A link
 * whose file name matches a file card of the same reply points at that card
 * (the nth link to a name points at the nth card of that name); any other
 * sandbox link becomes its plain label. The image form `![x](sandbox:...)`
 * loses its `!`, angle-bracket paths may hold spaces and parentheses, and
 * sandbox links inside code are left alone. `precedingTexts` are the earlier
 * text parts of the same reply, so duplicates keep their order across parts.
 */
export function resolveSandboxFileLinks(
  text: string,
  files: readonly OfficeOutputFile[],
  precedingTexts: readonly string[] = [],
): string {
  if (!hasSandboxReference(text)) {
    return text
  }

  const usageByName = new Map<string, number>()

  for (const precedingText of precedingTexts) {
    rewriteSandboxLinks(precedingText, files, usageByName)
  }

  return rewriteSandboxLinks(text, files, usageByName)
}
