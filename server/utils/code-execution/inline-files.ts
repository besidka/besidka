import type { ContainerFileRef } from '~~/server/utils/code-execution/container-files'
import {
  getFileExtension,
  getFileTypeExtension,
  sanitizeContainerFileName,
} from '~~/server/utils/code-execution/file-types'

export interface InlineRunFile {
  mediaType: string
  base64: string
}

export type InlineFileRef = Extract<ContainerFileRef, { provider: 'google' }>

const DATA_URL_PATTERN = /^data:([^;,]*)(?:;[^,]*)?;base64,/
const INPUT_FILE_PATTERN = /\binput_file_\d+\.\w+/i
const INPUT_IMAGE_PATTERN = /\binput_file_\d+\.(?:png|jpe?g|webp)\b/i
const STRING_LITERAL_PATTERN = /(['"])((?:(?!\1)[^\\\r\n]){1,200})\1/g
const READ_CALL_PATTERN
  = /(?:\bread_\w+|\bimread|\bload\w*|\bImage\.open|\bopen)\(\s*$/
const MENTION_CALL_PATTERN = /\b(?:print|endswith|glob)\([^)\r\n;]*$/
const WRITE_MODE_PATTERN = /^\s*,\s*(?:mode\s*=\s*)?['"][wax]/
const FALLBACK_IMAGE_NAME = 'chart'
const FALLBACK_FILE_NAME = 'file'

/**
 * Gemini has no file ids: everything a run writes to its working folder, and
 * every matplotlib figure it leaves open, comes back as a `file` chunk with
 * the bytes in a `data:` URL and no name.
 */
export function readInlineFileChunk(chunk: {
  type: string
  url?: unknown
  mediaType?: unknown
}): InlineRunFile | null {
  if (chunk.type !== 'file' || typeof chunk.url !== 'string') {
    return null
  }

  const match = DATA_URL_PATTERN.exec(chunk.url.slice(0, 500))

  if (!match) {
    return null
  }

  return {
    mediaType: typeof chunk.mediaType === 'string' && chunk.mediaType
      ? chunk.mediaType
      : match[1] ?? '',
    base64: chunk.url.slice(match[0].length),
  }
}

/** Gemini mounts the attachments of a message as `input_file_<n>.<ext>`. */
export function codeReadsInlineInputImage(code: string): boolean {
  return INPUT_IMAGE_PATTERN.test(code)
}

interface WrittenNames {
  names: string[]
  hasComputedName: boolean
}

function toCanonicalExtension(extension: string): string {
  return extension === 'jpeg' ? 'jpg' : extension
}

/**
 * The file names of one type that the code writes, in code order. A name the
 * code only reads, prints ("Chart saved as dice.png") or looks for
 * (`endswith('.csv')`) is left out. `hasComputedName` says that some name is
 * built at run time (an f-string, `name + '.png'`), so the list is not
 * complete.
 */
function readWrittenNames(code: string, extension: string): WrittenNames {
  const names = new Map<string, string>()
  let hasComputedName = false

  for (const match of code.matchAll(STRING_LITERAL_PATTERN)) {
    const literal = match[2] ?? ''
    const literalExtension = literal.startsWith('.')
      ? literal.slice(1).toLowerCase()
      : getFileExtension(literal)

    if (toCanonicalExtension(literalExtension) !== extension) {
      continue
    }

    const codeBefore = code.slice(Math.max(0, match.index - 200), match.index)

    if (MENTION_CALL_PATTERN.test(codeBefore)) {
      continue
    }

    if (/[{}%*]/.test(literal) || literal.startsWith('.')) {
      hasComputedName = true

      continue
    }

    const isRead = READ_CALL_PATTERN.test(codeBefore)
      && !WRITE_MODE_PATTERN.test(
        code.slice(match.index + match[0].length).slice(0, 40),
      )

    if (isRead || INPUT_FILE_PATTERN.test(literal)) {
      continue
    }

    const name = sanitizeContainerFileName(literal)

    if (!names.has(name.toLowerCase())) {
      names.set(name.toLowerCase(), name)
    }
  }

  return { names: [...names.values()], hasComputedName }
}

function countMatches(code: string, pattern: RegExp): number {
  return [...code.matchAll(pattern)].length
}

/**
 * Whether the open figures Gemini returned next to the saved images can only
 * be those same images: every figure the code creates is saved, and none is
 * cleared and drawn again. When in doubt the answer is no, because an image
 * shown twice is better than a lost chart.
 */
function savesEveryFigure(code: string): boolean {
  const saved = countMatches(code, /\bsavefig\(/g)
  const created = countMatches(code, /\b(?:figure|subplots)\(/g)

  return created > 0
    && created <= saved
    && !/\b(?:clf|cla)\(/.test(code)
}

export interface InlineFileNamer {
  next: (extension: string, isImage: boolean) => string
}

/** Names for files whose real name is not known, unique in one reply. */
export function createInlineFileNamer(): InlineFileNamer {
  const counts = new Map<string, number>()

  return {
    next(extension, isImage) {
      const base = isImage ? FALLBACK_IMAGE_NAME : FALLBACK_FILE_NAME
      const suffix = extension ? `.${extension}` : ''
      const count = (counts.get(`${base}${suffix}`) ?? 0) + 1

      counts.set(`${base}${suffix}`, count)

      return count === 1
        ? `${base}${suffix}`
        : `${base}-${count}${suffix}`
    },
  }
}

/**
 * Turns the unnamed files of one Gemini run into files to save, in the order
 * the run wrote them. Gemini sends the open figures first, then the written
 * files, newest first (checked live on 2026-12-24), so the names the code
 * writes are matched from the end of the list. They are used only when they
 * explain every file of that type; otherwise the files get neutral names. A
 * figure that was both saved and left open comes back twice: the exact copy,
 * or the unnamed one at another resolution (`savesEveryFigure`), is dropped.
 */
export function resolveInlineRunFiles(input: {
  files: readonly InlineRunFile[]
  code: string
  runId: string
  namer: InlineFileNamer
}): InlineFileRef[] {
  const oldestFirst = [...input.files].reverse()
  const unique = oldestFirst.filter((file, index) => {
    return oldestFirst.findIndex((other) => {
      return other.base64 === file.base64
    }) === index
  })
  const extensions = unique.map((file) => {
    return getFileTypeExtension(file.mediaType)
  })
  const written = new Map<string, WrittenNames>()

  for (const extension of new Set(extensions)) {
    written.set(extension, readWrittenNames(input.code, extension))
  }

  const seen = new Map<string, number>()
  const refs: InlineFileRef[] = []

  unique.forEach((file, index) => {
    const extension = extensions[index] ?? ''
    const isImage = file.mediaType.startsWith('image/')
    const position = seen.get(extension) ?? 0
    const total = extensions.filter(other => other === extension).length
    const { names, hasComputedName } = written.get(extension)
      ?? { names: [], hasComputedName: true }
    const isExplained = !hasComputedName
      && (names.length === total
        || (extension === 'png' && names.length < total))

    seen.set(extension, position + 1)

    const writtenName = isExplained ? names[position] : undefined

    if (
      !writtenName
      && isExplained
      && names.length > 0
      && savesEveryFigure(input.code)
    ) {
      return
    }

    refs.push({
      provider: 'google',
      fileId: `${input.runId}:${index}`,
      filename: writtenName ?? input.namer.next(extension, isImage),
      base64: file.base64,
    })
  })

  return refs
}
