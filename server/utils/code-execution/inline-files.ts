import type { ContainerFileRef } from '~~/server/utils/code-execution/container-files'
import {
  getAllowedFileExtensions,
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
  = /(?:\bread_\w+|\bimread|\bload\w*|\bImage|\bexists|\bgetsize|\bopen)\(\s*$/
const MENTION_CALL_PATTERN = /\b(?:print|endswith|glob)\([^)\r\n;]*$/
const WRITE_MODE_PATTERN = /^\s*,\s*(?:mode\s*=\s*)?['"][wax]/
const WRITE_CALL_PATTERN = /[\w\]]\(\s*(?:\w+\s*=\s*)?$/
const ASSIGNMENT_PATTERN = /(?:^|[\n;])[ \t]*([A-Za-z_]\w*)\s*=\s*$/
const NESTED_LINE_PATTERN
  = /^(?:[ \t]|(?:def|class|if|elif|else|for|while|try|except|finally)\b)/
const OUTSIDE_PATH_PATTERN = /^(?:[/~]|\.\.|[a-z]:)/i
const TSV_MEDIA_TYPES = new Set([
  'text/tsv',
  'text/x-tsv',
  'application/tsv',
  'application/x-tsv',
])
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
  isOrderCertain: boolean
}

interface NameMention {
  name: string
  positions: number[]
  isCertain: boolean
}

function toCanonicalExtension(extension: string): string {
  return extension === 'jpeg' ? 'jpg' : extension
}

/**
 * The extension for a media type as Gemini reports it, or an empty string.
 */
export function getInlineFileExtension(mediaType: string): string {
  const type = mediaType.split(';')[0]!.trim().toLowerCase()

  return TSV_MEDIA_TYPES.has(type) ? 'tsv' : getFileTypeExtension(type)
}

/**
 * Where the code uses a name to write a file: the call that takes it first,
 * or the first use of the variable it is assigned to. `null` when neither is
 * clear, for example a name in a list or after a folder.
 */
function findWritePosition(
  code: string,
  codeBefore: string,
  literal: { start: number, end: number },
): number | null {
  if (WRITE_CALL_PATTERN.test(codeBefore)) {
    return literal.start
  }

  const variable = ASSIGNMENT_PATTERN.exec(codeBefore)?.[1]

  if (!variable) {
    return null
  }

  const uses = code.slice(literal.end)
    .matchAll(new RegExp(`\\b${variable}\\b(?!\\s*=)`, 'g'))

  for (const use of uses) {
    const position = literal.end + use.index
    const beforeUse = code.slice(Math.max(0, position - 200), position)

    if (!MENTION_CALL_PATTERN.test(beforeUse)) {
      return position
    }
  }

  return null
}

/**
 * A statement at the top level runs once and in code order. A line inside a
 * function, a loop or a condition may run later, more than once or never.
 */
function isTopLevelStatement(code: string, position: number): boolean {
  const lineStart = code.lastIndexOf('\n', position - 1) + 1

  return !NESTED_LINE_PATTERN.test(code.slice(lineStart))
}

/**
 * The file names of one type that the code writes, in the order it writes
 * them. A name the code only reads, prints ("Chart saved as dice.png") or
 * looks for (`endswith('.csv')`) is left out. `hasComputedName` says that
 * some name is built at run time (an f-string, `name + '.png'`), so the list
 * is not complete. `isOrderCertain` is false when a name is written inside a
 * function, a loop or a condition, more than once, or outside the working
 * folder, so the files can come in another order or not at all.
 */
function readWrittenNames(code: string, extension: string): WrittenNames {
  const mentions = new Map<string, NameMention>()
  let hasComputedName = false

  for (const match of code.matchAll(STRING_LITERAL_PATTERN)) {
    const literal = match[2] ?? ''
    const literalExtension = literal.startsWith('.')
      ? literal.slice(1).toLowerCase()
      : getFileExtension(literal)

    if (toCanonicalExtension(literalExtension) !== extension) {
      continue
    }

    const literalEnd = match.index + match[0].length
    const codeBefore = code.slice(Math.max(0, match.index - 200), match.index)

    if (MENTION_CALL_PATTERN.test(codeBefore)) {
      continue
    }

    if (/[{}%*]/.test(literal) || literal.startsWith('.')) {
      hasComputedName = true

      continue
    }

    const isRead = READ_CALL_PATTERN.test(codeBefore)
      && !WRITE_MODE_PATTERN.test(code.slice(literalEnd, literalEnd + 40))

    if (isRead || INPUT_FILE_PATTERN.test(literal)) {
      continue
    }

    const name = sanitizeContainerFileName(literal)
    const mention = mentions.get(name.toLowerCase())
      ?? { name, positions: [], isCertain: true }
    const position = findWritePosition(code, codeBefore, {
      start: match.index,
      end: literalEnd,
    })

    mentions.set(name.toLowerCase(), mention)

    if (position === null) {
      continue
    }

    mention.positions.push(position)
    mention.isCertain &&= isTopLevelStatement(code, position)
      && !OUTSIDE_PATH_PATTERN.test(literal)
  }

  const written = [...mentions.values()].sort((first, second) => {
    return (first.positions[0] ?? 0) - (second.positions[0] ?? 0)
  })

  return {
    names: written.map(mention => mention.name),
    hasComputedName,
    isOrderCertain: written.every((mention) => {
      return mention.isCertain && mention.positions.length === 1
    }),
  }
}

/**
 * The extensions of the files of one run. Files of a type we do not know take
 * the extension of the names the code writes that no other file explains,
 * when these names are all of one type and there is one for each file. The
 * bytes are still checked against that extension before a file is saved.
 */
function resolveExtensions(
  files: readonly InlineRunFile[],
  code: string,
): string[] {
  const extensions = files.map(file => getInlineFileExtension(file.mediaType))
  const unknownCount = extensions.filter(extension => !extension).length

  if (unknownCount === 0) {
    return extensions
  }

  const unexplained = getAllowedFileExtensions()
    .filter(extension => !extensions.includes(extension))
    .map(extension => ({ extension, ...readWrittenNames(code, extension) }))
    .filter(({ names, hasComputedName }) => {
      return hasComputedName || names.length > 0
    })
  const [written] = unexplained

  if (
    !written
    || unexplained.length > 1
    || written.hasComputedName
    || written.names.length !== unknownCount
  ) {
    return extensions
  }

  return extensions.map(known => known || written.extension)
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
 * the run wrote them. Gemini sends written files newest first (checked live on
 * 2026-12-24), so the names the code writes are matched from the end of the
 * list. They are used only when there is one for each file of the type and,
 * with more than one file, when their order is certain. Otherwise the files
 * get neutral names, because a wrong name is worse. A figure that was both
 * saved and left open can come back twice: only an exact copy is dropped. A
 * copy at another resolution stays, because nothing tells it from another
 * chart, and a chart shown twice is better than a lost one.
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
  const extensions = resolveExtensions(unique, input.code)
  const written = new Map<string, WrittenNames>()

  for (const extension of new Set(extensions)) {
    if (extension) {
      written.set(extension, readWrittenNames(input.code, extension))
    }
  }

  const seen = new Map<string, number>()
  const refs: InlineFileRef[] = []

  unique.forEach((file, index) => {
    const extension = extensions[index] ?? ''
    const isImage = file.mediaType.startsWith('image/')
    const position = seen.get(extension) ?? 0
    const total = extensions.filter(other => other === extension).length
    const { names, hasComputedName, isOrderCertain } = written.get(extension)
      ?? { names: [], hasComputedName: true, isOrderCertain: false }
    const isExplained = !hasComputedName
      && names.length === total
      && (total === 1 || isOrderCertain)

    seen.set(extension, position + 1)

    refs.push({
      provider: 'google',
      fileId: `${input.runId}:${index}`,
      filename: (isExplained ? names[position] : undefined)
        ?? input.namer.next(extension, isImage),
      base64: file.base64,
    })
  })

  return refs
}
