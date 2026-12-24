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

/** The code after the closing bracket of the call that starts at `start`. */
function readCodeAfterCall(code: string, start: number): string {
  let depth = 0

  for (let index = start; index < code.length; index++) {
    if (code[index] === '(') {
      depth++
    } else if (code[index] === ')' && --depth === 0) {
      return code.slice(index + 1)
    }
  }

  return ''
}

/**
 * Whether the figure the code saves is for certain also returned as an open
 * figure: nothing was closed before it was saved, and it is then shown, or
 * left open at the end, with no other statement in between. With one saved
 * file and one more image in the run, that image is a copy of the file. Any
 * other code gets a "no", because an image shown twice is better than a lost
 * chart.
 */
function leavesSavedFigureOpen(code: string): boolean {
  const saves = [...code.matchAll(/\bsavefig\(/g)]
  const [save] = saves

  if (
    !save
    || saves.length > 1
    || !isTopLevelStatement(code, save.index)
    || /\bclose\(/.test(code.slice(0, save.index))
  ) {
    return false
  }

  const rest = readCodeAfterCall(code, save.index)
    .split(/[\n;]/)
    .map(line => line.trim())
    .filter(line => line && !/^(?:#|print\(.*\)$)/.test(line))
  const [next] = rest

  return next === undefined || /^plt\.show\(/.test(next)
}

/**
 * The extensions of the files of one run. A type we do not know takes the
 * extension of the only name the code writes that no other file explains. The
 * bytes are still checked against that extension before the file is saved.
 */
function resolveExtensions(
  files: readonly InlineRunFile[],
  code: string,
): string[] {
  const extensions = files.map(file => getInlineFileExtension(file.mediaType))
  const unknownCount = extensions.filter(extension => !extension).length

  if (unknownCount !== 1) {
    return extensions
  }

  const unexplained = getAllowedFileExtensions()
    .filter(extension => !extensions.includes(extension))
    .map(extension => readWrittenNames(code, extension))

  if (unexplained.some(({ hasComputedName }) => hasComputedName)) {
    return extensions
  }

  const names = unexplained.flatMap(written => written.names)

  if (names.length !== 1) {
    return extensions
  }

  const extension = toCanonicalExtension(getFileExtension(names[0]!))

  return extensions.map(known => known || extension)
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
 * writes are matched from the end of the list. With more than one file of a
 * type they are used only when their order is certain; otherwise the files
 * get neutral names, because a wrong name is worse. A figure that was both
 * saved and left open comes back twice: the exact copy is dropped, and so is
 * a copy at another resolution when the code proves that it is one
 * (`leavesSavedFigureOpen`).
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
    const isOnlyFile = names.length === 1 && total === 1
    const mayHaveOpenFigures = extension === 'png' && names.length < total
    const isExplained = !hasComputedName
      && (isOnlyFile
        || (isOrderCertain
          && (names.length === total || mayHaveOpenFigures)))

    seen.set(extension, position + 1)

    const isCopyOfSavedFigure = isExplained
      && extension === 'png'
      && position === 1
      && names.length === 1
      && total === 2
      && leavesSavedFigureOpen(input.code)

    if (isCopyOfSavedFigure) {
      return
    }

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
