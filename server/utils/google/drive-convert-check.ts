import { Inflate } from 'fflate'
import { readZipDirectory } from '@besidka/doc-renderer/zip'
import type { ZipEntry } from '@besidka/doc-renderer/zip'
import type { OfficeFormat } from '#shared/utils/office-files'
import { OFFICE_UPLOAD_ZIP_LIMITS } from '~~/server/utils/files/office-upload-check'

export type ConvertContentVerdict = 'ok' | 'external_content' | 'unreadable'

const INFLATE_SLICE_BYTES = 64 * 1024
const SCAN_BYTES_MAX = 50 * 1024 * 1024
const MARKUP_MAX_CHARS = 64 * 1024
const DEFLATE_METHOD = 8
const STORED_METHOD = 0

const NETWORK_FUNCTION_PATTERN
  = /\b(?:IMAGE|IMPORTXML|IMPORTHTML|IMPORTDATA|IMPORTFEED|IMPORTRANGE)\s*\(/i

const FORMULA_ELEMENTS: ReadonlySet<string> = new Set([
  'f',
  'formula',
  'formula1',
  'formula2',
  'definedname',
  'calculatedcolumnformula',
  'totalsrowformula',
])

const INTEREST_PATTERN = new RegExp(
  '<\\s*/?\\s*(?:[^\\s<>:/]+:)?(?:f|formula[12]?|definedname'
  + '|calculatedcolumnformula|totalsrowformula|cfvo|relationship|webpr)'
  + '(?=[\\s/>])|<[!?]',
  'i',
)

const RELATIONSHIP_ATTRIBUTES: ReadonlySet<string> = new Set([
  'type',
  'targetmode',
])
const CFVO_ATTRIBUTES: ReadonlySet<string> = new Set(['type', 'val'])
const CONNECTIONS_PART = 'xl/connections.xml'
const WEB_QUERY_ELEMENT = 'webpr'
const WEB_QUERY_URL_ATTRIBUTE = 'url'

const XML_DECLARATION_PATTERN = /^xml\s/i
const UTF8_ENCODING_PATTERN = /\bencoding\s*=\s*["']\s*utf-?8\s*["']/i
const ENCODING_ATTRIBUTE_PATTERN = /\bencoding\s*=/i
const EXTERNAL_LINKS_PREFIX = 'xl/externallinks/'
const HYPERLINK_TYPE_SUFFIX = '/hyperlink'

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: '\'',
}

class ScanStop extends Error {
  constructor(readonly verdict: Exclude<ConvertContentVerdict, 'ok'>) {
    super(verdict)
  }
}

function decodeXmlText(text: string): string {
  return text.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (match, body: string) => {
      if (body.startsWith('#x') || body.startsWith('#X')) {
        return safeCodePoint(Number.parseInt(body.slice(2), 16), match)
      }

      if (body.startsWith('#')) {
        return safeCodePoint(Number.parseInt(body.slice(1), 10), match)
      }

      return NAMED_ENTITIES[body.toLowerCase()] ?? match
    },
  )
}

function safeCodePoint(codePoint: number, fallback: string): string {
  return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10FFFF
    ? String.fromCodePoint(codePoint)
    : fallback
}

function localNameOf(tagBody: string): string {
  const name = /^\/?\s*([^\s/>]+)/.exec(tagBody)?.[1] ?? ''
  const separator = name.indexOf(':')

  return (separator >= 0 ? name.slice(separator + 1) : name).toLowerCase()
}

/**
 * Reads the unprefixed attributes of a tag. A prefixed attribute whose local
 * name is one this scanner decides on, or a name that repeats, is a tag a
 * parser could read another way, so it fails closed as `unreadable`.
 */
function readUnprefixedAttributes(
  tagBody: string,
  decisive: ReadonlySet<string>,
): Map<string, string> {
  const attributes = new Map<string, string>()
  const pattern = /([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g

  for (const match of tagBody.matchAll(pattern)) {
    const name = match[1]!.toLowerCase()
    const separator = name.indexOf(':')

    if (separator >= 0) {
      if (decisive.has(name.slice(separator + 1))) {
        throw new ScanStop('unreadable')
      }

      continue
    }

    if (attributes.has(name)) {
      throw new ScanStop('unreadable')
    }

    attributes.set(name, decodeXmlText(match[2] ?? match[3] ?? ''))
  }

  return attributes
}

function isExternalNonHyperlink(tagBody: string): boolean {
  const attributes = readUnprefixedAttributes(tagBody, RELATIONSHIP_ATTRIBUTES)
  const targetMode = attributes.get('targetmode')?.trim().toLowerCase()
  const type = attributes.get('type')?.trim().toLowerCase() ?? ''

  return targetMode === 'external' && !type.endsWith(HYPERLINK_TYPE_SUFFIX)
}

function isNetworkConditionalFormat(tagBody: string): boolean {
  const attributes = readUnprefixedAttributes(tagBody, CFVO_ATTRIBUTES)

  return attributes.get('type')?.trim().toLowerCase() === 'formula'
    && NETWORK_FUNCTION_PATTERN.test(attributes.get('val') ?? '')
}

function isWebQuery(tagBody: string, localName: string): boolean {
  if (localName === WEB_QUERY_ELEMENT) {
    return true
  }

  const pattern = /([^\s=/]+)\s*=\s*(?:"[^"]*"|'[^']*')/g

  return [...tagBody.matchAll(pattern)].some((match) => {
    const name = match[1]!.toLowerCase()

    return name.slice(name.indexOf(':') + 1) === WEB_QUERY_URL_ATTRIBUTE
  })
}

type ScanMode = 'formulas' | 'relationships' | 'connections'

/**
 * Whether a processing instruction is anything but an XML declaration that
 * names an encoding other than UTF-8: the scanner reads every part as UTF-8.
 */
function isUtf8Declaration(instruction: string): boolean {
  if (!XML_DECLARATION_PATTERN.test(instruction)) {
    return true
  }

  return !ENCODING_ATTRIBUTE_PATTERN.test(instruction)
    || UTF8_ENCODING_PATTERN.test(instruction)
}

/**
 * A small streaming XML scanner over decoded text: it tracks tags (with
 * quoted attribute values), comments, processing instructions and CDATA,
 * so text split by a comment or held in CDATA is read as the parser would
 * read it. A document type declaration fails closed, because its entities
 * could spell a function name this scanner would not expand. In `formulas`
 * mode it collects the text of formula elements and stops at a function
 * that fetches from the network; in `relationships` mode it stops at an
 * external relationship that is not a hyperlink. A tag or a formula longer
 * than any real one fails closed as `unreadable`.
 */
function createXmlScanner(mode: ScanMode) {
  let state: 'text' | 'tag' | 'comment' | 'pi' | 'cdata' = 'text'
  let markup = ''
  let quote = ''
  let formulaDepth = 0
  let formulaText = ''

  function appendFormulaText(text: string) {
    if (formulaDepth === 0) {
      return
    }

    formulaText += text

    if (formulaText.length > MARKUP_MAX_CHARS) {
      throw new ScanStop('unreadable')
    }
  }

  function closeFormula() {
    if (NETWORK_FUNCTION_PATTERN.test(decodeXmlText(formulaText))) {
      throw new ScanStop('external_content')
    }

    formulaText = ''
  }

  function handleTag(tagBody: string) {
    const isEnd = tagBody.startsWith('/')
    const isSelfClosing = tagBody.trimEnd().endsWith('/')
    const localName = localNameOf(tagBody)

    if (mode === 'relationships') {
      if (
        !isEnd
        && localName === 'relationship'
        && isExternalNonHyperlink(tagBody)
      ) {
        throw new ScanStop('external_content')
      }

      return
    }

    if (mode === 'connections' && !isEnd && isWebQuery(tagBody, localName)) {
      throw new ScanStop('external_content')
    }

    if (
      !isEnd
      && localName === 'cfvo'
      && isNetworkConditionalFormat(tagBody)
    ) {
      throw new ScanStop('external_content')
    }

    if (!FORMULA_ELEMENTS.has(localName) || isSelfClosing) {
      return
    }

    if (isEnd) {
      formulaDepth = Math.max(formulaDepth - 1, 0)

      if (formulaDepth === 0) {
        closeFormula()
      }

      return
    }

    formulaDepth += 1
  }

  function growMarkup(character: string) {
    markup += character

    if (markup.length > MARKUP_MAX_CHARS) {
      throw new ScanStop('unreadable')
    }
  }

  function isIdle(): boolean {
    return state === 'text' && formulaDepth === 0
  }

  function skippableHead(text: string): number {
    if (mode === 'connections' || !isIdle() || INTEREST_PATTERN.test(text)) {
      return 0
    }

    const lastOpening = text.lastIndexOf('<')

    return lastOpening < 0 ? text.length : lastOpening
  }

  function push(chunk: string) {
    if (chunk.includes('\u0000')) {
      throw new ScanStop('unreadable')
    }

    const text = chunk.slice(skippableHead(chunk))

    for (const character of text) {
      if (state === 'text') {
        if (character === '<') {
          state = 'tag'
          markup = ''
          quote = ''
        } else {
          appendFormulaText(character)
        }

        continue
      }

      if (state === 'tag') {
        if (quote) {
          if (character === quote) {
            quote = ''
          }

          growMarkup(character)

          continue
        }

        if (character === '"' || character === '\'') {
          quote = character
          growMarkup(character)

          continue
        }

        if (character !== '>') {
          growMarkup(character)

          if (markup === '!--') {
            state = 'comment'
            markup = ''
          } else if (markup === '![CDATA[') {
            state = 'cdata'
            markup = ''
          } else if (markup === '?') {
            state = 'pi'
            markup = ''
          }

          continue
        }

        state = 'text'

        if (markup.startsWith('!')) {
          throw new ScanStop('unreadable')
        }

        handleTag(markup)

        continue
      }

      growMarkup(character)

      const terminator = state === 'comment'
        ? '-->'
        : state === 'cdata' ? ']]>' : '?>'

      if (!markup.endsWith(terminator)) {
        continue
      }

      if (state === 'cdata') {
        appendFormulaText(markup.slice(0, -terminator.length))
      }

      if (state === 'pi' && !isUtf8Declaration(markup)) {
        throw new ScanStop('unreadable')
      }

      state = 'text'
      markup = ''
    }
  }

  return { push }
}

function scanModeOf(name: string, format: OfficeFormat): ScanMode | null {
  if (name.endsWith('.rels')) {
    return 'relationships'
  }

  if (format === 'xlsx' && name === CONNECTIONS_PART) {
    return 'connections'
  }

  if (format === 'xlsx' && name.endsWith('.xml')) {
    return 'formulas'
  }

  return null
}

function scanEntry(
  archive: Uint8Array,
  entry: ZipEntry,
  mode: ScanMode,
  budget: { remainingBytes: number },
): void {
  const raw = archive.subarray(
    entry.dataOffset,
    entry.dataOffset + entry.compressedSize,
  )
  const scanner = createXmlScanner(mode)
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const cap = Math.min(
    entry.uncompressedSize,
    OFFICE_UPLOAD_ZIP_LIMITS.entryBytesMax,
  )
  let written = 0

  const consume = (chunk: Uint8Array, isLast: boolean) => {
    written += chunk.length
    budget.remainingBytes -= chunk.length

    if (written > cap || budget.remainingBytes < 0) {
      throw new ScanStop('unreadable')
    }

    scanner.push(decoder.decode(chunk, { stream: !isLast }))
  }

  if (entry.method === STORED_METHOD) {
    consume(raw, true)

    return
  }

  if (entry.method !== DEFLATE_METHOD) {
    throw new ScanStop('unreadable')
  }

  const inflater = new Inflate((chunk, isLast) => {
    consume(chunk, isLast)
  })

  try {
    for (let start = 0; start < raw.length; start += INFLATE_SLICE_BYTES) {
      const end = Math.min(start + INFLATE_SLICE_BYTES, raw.length)

      inflater.push(raw.subarray(start, end), end === raw.length)
    }

    if (raw.length === 0) {
      inflater.push(new Uint8Array(0), true)
    }
  } catch (exception) {
    if (exception instanceof ScanStop) {
      throw exception
    }

    throw new ScanStop('unreadable')
  }
}

/**
 * Whether an Office file may be converted into a Google file without
 * bringing in content Google would fetch from the internet: a spreadsheet
 * formula that calls IMAGE, IMPORTXML, IMPORTHTML, IMPORTDATA, IMPORTFEED or
 * IMPORTRANGE (cell formulas, conditional and validation formulas, table
 * column and totals formulas, `cfvo` formula values, defined names, in every
 * `.xml` part of the package, wherever the workbook's relationships place a
 * sheet), an external link part (`xl/externalLinks/`), a web query in
 * `xl/connections.xml`, or, in any format, a relationship with
 * `TargetMode="External"` that is not a hyperlink (an image, an OLE object,
 * an attached template, a frame). Reads the archive through the same bounds
 * as an Office upload (`OFFICE_UPLOAD_ZIP_LIMITS`), inflates only the parts
 * it scans with a cap on the declared size and 50 MB in all, never holds a
 * whole part as text, skips the chunks of a part that hold no element it
 * decides on, and answers `unreadable` for anything it cannot check
 * (invalid UTF-8, a NUL character as in UTF-16, an XML declaration with
 * another encoding, a document type declaration, a prefixed or repeated
 * `Type`, `TargetMode` or `cfvo` attribute), so the caller refuses. Known
 * limit: a sheet stored under a name that does not end in `.xml` is not
 * scanned.
 */
export function checkOfficeConvertContent(
  bytes: Uint8Array,
  format: OfficeFormat,
): ConvertContentVerdict {
  const directory = readZipDirectory(bytes, OFFICE_UPLOAD_ZIP_LIMITS)

  if (!directory.ok) {
    return 'unreadable'
  }

  const budget = { remainingBytes: SCAN_BYTES_MAX }

  try {
    for (const entry of directory.directory.entries) {
      const name = entry.name.toLowerCase()

      if (format === 'xlsx' && name.startsWith(EXTERNAL_LINKS_PREFIX)) {
        return 'external_content'
      }

      const mode = scanModeOf(name, format)

      if (mode) {
        scanEntry(bytes, entry, mode, budget)
      }
    }
  } catch (exception) {
    if (exception instanceof ScanStop) {
      return exception.verdict
    }

    return 'unreadable'
  }

  return 'ok'
}
