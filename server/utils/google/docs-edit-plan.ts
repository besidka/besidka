import {
  GOOGLE_DOCS_REPLACE_ALL_MAX_MATCHES,
} from '#shared/utils/google-docs-edit'
import type { GoogleDocsChange } from '#shared/utils/google-docs-edit'

/**
 * Plans a Google Docs `documents.batchUpdate` from text-based changes the
 * model sends. The model never computes an index: the server reads the live
 * document, finds each quoted text, computes UTF-16 ranges and orders the
 * requests from the end of the document to its start, so no request moves
 * the range of a later one. Pending suggestions and non-text elements
 * (smart chips, images, page breaks) are opaque: a quoted text can never
 * match them or span them, so a change never lands inside a suggestion.
 */

const OPAQUE = '￼'
const HEADING_STYLES = new Set([
  'TITLE',
  'SUBTITLE',
  'HEADING_1',
  'HEADING_2',
  'HEADING_3',
  'HEADING_4',
  'HEADING_5',
  'HEADING_6',
])

const LOOSE_CHARACTERS: Readonly<Record<string, string>> = {
  '‘': '\'',
  '’': '\'',
  '‚': '\'',
  '‛': '\'',
  '′': '\'',
  '“': '"',
  '”': '"',
  '„': '"',
  '‟': '"',
  '″': '"',
  ' ': ' ',
  ' ': ' ',
  ' ': ' ',
  '–': '-',
  '—': '-',
  '‑': '-',
}

export interface DocsParagraph {
  tabId: string | null
  text: string
  indexes: number[]
  startIndex: number
  endIndex: number
  namedStyleType: string | null
  /**
   * True for the last paragraph of a body, cell or tab, and for a
   * paragraph right before a table: Docs refuses to delete the newline
   * that ends either, so a whole-paragraph delete keeps it.
   */
  isLastInSegment: boolean
}

export interface DocsRange {
  tabId: string | null
  startIndex: number
  endIndex: number
}

export type DocsBatchRequest = Record<string, unknown>

export type DocsPlanFailureCode
  = | 'not_found'
    | 'ambiguous'
    | 'too_many_matches'
    | 'overlap'
    | 'unreadable'

export type DocsPlanResult
  = | {
    ok: true
    requests: DocsBatchRequest[]
    matches: number[]
  }
  | {
    ok: false
    code: DocsPlanFailureCode
    changeIndex: number | null
    count?: number
  }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function numberOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) ? value : null
}

function hasSuggestion(element: Record<string, unknown>): boolean {
  const run = element.textRun

  if (!isRecord(run)) {
    return false
  }

  const inserted = run.suggestedInsertionIds
  const deleted = run.suggestedDeletionIds

  return (Array.isArray(inserted) && inserted.length > 0)
    || (Array.isArray(deleted) && deleted.length > 0)
}

function readParagraph(
  element: Record<string, unknown>,
  tabId: string | null,
): DocsParagraph | null {
  const paragraph = element.paragraph
  const startIndex = numberOf(element.startIndex) ?? 0
  const endIndex = numberOf(element.endIndex)

  if (!isRecord(paragraph) || endIndex === null) {
    return null
  }

  const elements = Array.isArray(paragraph.elements) ? paragraph.elements : []
  const style = isRecord(paragraph.paragraphStyle)
    ? paragraph.paragraphStyle
    : {}
  let text = ''
  const indexes: number[] = []

  for (const item of elements) {
    if (!isRecord(item)) {
      continue
    }

    const itemStart = numberOf(item.startIndex) ?? startIndex
    const itemEnd = numberOf(item.endIndex)

    if (itemEnd === null || itemEnd <= itemStart) {
      continue
    }

    const run = item.textRun
    const content = isRecord(run) && typeof run.content === 'string'
      ? run.content
      : null
    const isPlainText = content !== null
      && content.length === itemEnd - itemStart
      && !hasSuggestion(item)

    for (let offset = 0; offset < itemEnd - itemStart; offset++) {
      text += isPlainText ? content[offset] : OPAQUE
      indexes.push(itemStart + offset)
    }
  }

  return {
    tabId,
    text,
    indexes,
    startIndex,
    endIndex,
    namedStyleType: typeof style.namedStyleType === 'string'
      ? style.namedStyleType
      : null,
    isLastInSegment: false,
  }
}

function collectParagraphs(
  content: unknown,
  tabId: string | null,
  into: DocsParagraph[],
) {
  if (!Array.isArray(content)) {
    return
  }

  const segmentStart = into.length
  let previousParagraph: DocsParagraph | null = null

  for (const element of content) {
    if (!isRecord(element)) {
      continue
    }

    if (isRecord(element.paragraph)) {
      const paragraph = readParagraph(element, tabId)

      if (paragraph) {
        into.push(paragraph)
      }

      previousParagraph = paragraph
      continue
    }

    const table = element.table

    if (previousParagraph && isRecord(table)) {
      previousParagraph.isLastInSegment = true
    }

    previousParagraph = null

    if (!isRecord(table) || !Array.isArray(table.tableRows)) {
      continue
    }

    for (const row of table.tableRows) {
      if (!isRecord(row) || !Array.isArray(row.tableCells)) {
        continue
      }

      for (const cell of row.tableCells) {
        if (isRecord(cell)) {
          collectParagraphs(cell.content, tabId, into)
        }
      }
    }
  }

  const last = into.at(-1)

  if (last && into.length > segmentStart) {
    last.isLastInSegment = true
  }
}

function collectTabs(
  tabs: unknown,
  into: DocsParagraph[],
) {
  if (!Array.isArray(tabs)) {
    return
  }

  for (const tab of tabs) {
    if (!isRecord(tab)) {
      continue
    }

    const properties = isRecord(tab.tabProperties) ? tab.tabProperties : {}
    const tabId = typeof properties.tabId === 'string'
      ? properties.tabId
      : null
    const documentTab = isRecord(tab.documentTab) ? tab.documentTab : null
    const body = documentTab && isRecord(documentTab.body)
      ? documentTab.body
      : null

    if (body) {
      collectParagraphs(body.content, tabId, into)
    }

    collectTabs(tab.childTabs, into)
  }
}

/**
 * Every body paragraph of every tab (table cells included), in document
 * order. Headers, footers and footnotes are not edited.
 */
export function readDocsParagraphs(document: unknown): DocsParagraph[] {
  const paragraphs: DocsParagraph[] = []

  if (!isRecord(document)) {
    return paragraphs
  }

  if (Array.isArray(document.tabs) && document.tabs.length > 0) {
    collectTabs(document.tabs, paragraphs)

    return paragraphs
  }

  const body = isRecord(document.body) ? document.body : null

  if (body) {
    collectParagraphs(body.content, null, paragraphs)
  }

  return paragraphs
}

function loosen(text: string): string {
  let loose = ''

  for (const character of text) {
    const mapped = LOOSE_CHARACTERS[character] ?? character

    loose += character.length === 2 ? character : mapped
  }

  return loose
}

interface DocsMatch {
  paragraph: DocsParagraph
  offset: number
  length: number
}

function findAll(
  paragraphs: readonly DocsParagraph[],
  needle: string,
  loose: boolean,
): DocsMatch[] {
  const matches: DocsMatch[] = []
  const target = loose ? loosen(needle) : needle

  for (const paragraph of paragraphs) {
    const haystack = loose ? loosen(paragraph.text) : paragraph.text
    let from = 0

    while (from <= haystack.length - target.length) {
      const found = haystack.indexOf(target, from)

      if (found < 0) {
        break
      }

      matches.push({ paragraph, offset: found, length: target.length })
      from = found + target.length
    }
  }

  return matches
}

const MARKDOWN_BLOCK_MARKER = /^(?:#{1,6}|[-*+]|\d{1,3}[.)])[ \t]+/

/**
 * The quote without a leading Markdown heading or list marker (`# `, `- `,
 * `* `, `+ `, `1. `), or null when it has none. Models see an attached Doc
 * as Markdown and often quote `# Section A` while the Doc text is
 * `Section A`.
 */
export function stripMarkdownBlockMarker(text: string): string | null {
  const stripped = text.replace(MARKDOWN_BLOCK_MARKER, '')

  return stripped !== text && stripped.trim().length > 0 ? stripped : null
}

function findQuoted(
  paragraphs: readonly DocsParagraph[],
  needle: string,
): DocsMatch[] {
  const exact = findAll(paragraphs, needle, false)

  return exact.length > 0 ? exact : findAll(paragraphs, needle, true)
}

interface FoundMatches {
  matches: DocsMatch[]
  strippedMarker: boolean
}

/**
 * Finds a quote as written, and only when it is missing, the same quote
 * without a leading Markdown marker at the start of a paragraph, since the
 * marker stands for the paragraph's style and is not in its text.
 */
function findMatches(
  paragraphs: readonly DocsParagraph[],
  needle: string,
): FoundMatches {
  const matches = findQuoted(paragraphs, needle)
  const stripped = stripMarkdownBlockMarker(needle)

  if (matches.length > 0 || !stripped) {
    return { matches, strippedMarker: false }
  }

  return {
    matches: findQuoted(paragraphs, stripped).filter((match) => {
      return match.offset === 0
    }),
    strippedMarker: true,
  }
}

function rangeOf(match: DocsMatch): DocsRange {
  const first = match.paragraph.indexes[match.offset] as number
  const last = match.paragraph.indexes[
    match.offset + match.length - 1
  ] as number

  return {
    tabId: match.paragraph.tabId,
    startIndex: first,
    endIndex: last + 1,
  }
}

interface PlannedOperation {
  changeIndex: number
  tabId: string | null
  position: number
  rangeEnd: number
  requests: DocsBatchRequest[]
}

function withTab(
  location: Record<string, unknown>,
  tabId: string | null,
): Record<string, unknown> {
  return tabId ? { ...location, tabId } : location
}

function replaceOperation(
  changeIndex: number,
  range: DocsRange,
  text: string,
): PlannedOperation {
  const requests: DocsBatchRequest[] = [{
    deleteContentRange: {
      range: withTab({
        startIndex: range.startIndex,
        endIndex: range.endIndex,
      }, range.tabId),
    },
  }]

  if (text.length > 0) {
    requests.push({
      insertText: {
        location: withTab({ index: range.startIndex }, range.tabId),
        text,
      },
    })
  }

  return {
    changeIndex,
    tabId: range.tabId,
    position: range.startIndex,
    rangeEnd: range.endIndex,
    requests,
  }
}

function deleteRangeOf(match: DocsMatch): DocsRange {
  const range = rangeOf(match)
  const paragraph = match.paragraph
  const visible = paragraph.text.replace(/\n$/, '')
  const isWholeParagraph = match.offset === 0
    && match.length === visible.length

  if (isWholeParagraph && !paragraph.isLastInSegment) {
    return { ...range, endIndex: range.endIndex + 1 }
  }

  return range
}

function insertAfterOperation(
  changeIndex: number,
  paragraph: DocsParagraph,
  text: string,
): PlannedOperation {
  const index = paragraph.endIndex - 1
  const inserted = `\n${text}`
  const requests: DocsBatchRequest[] = [{
    insertText: {
      location: withTab({ index }, paragraph.tabId),
      text: inserted,
    },
  }]

  const isHeading = !!paragraph.namedStyleType
    && HEADING_STYLES.has(paragraph.namedStyleType)

  if (isHeading) {
    requests.push({
      updateParagraphStyle: {
        range: withTab({
          startIndex: index + 1,
          endIndex: index + inserted.length,
        }, paragraph.tabId),
        paragraphStyle: { namedStyleType: 'NORMAL_TEXT' },
        fields: 'namedStyleType',
      },
    })
  }

  return {
    changeIndex,
    tabId: paragraph.tabId,
    position: index,
    rangeEnd: index,
    requests,
  }
}

function overlaps(first: PlannedOperation, second: PlannedOperation): boolean {
  if (first.tabId !== second.tabId) {
    return false
  }

  const firstEnd = Math.max(first.rangeEnd, first.position + 1)
  const secondEnd = Math.max(second.rangeEnd, second.position + 1)

  return first.position < secondEnd && second.position < firstEnd
}

/**
 * Builds the batch for `changes` against a `documents.get` answer. Fails,
 * naming the change, when a quoted text is missing, matches more than once
 * without `all`, or when two changes touch the same text.
 */
export function planDocsEdit(
  document: unknown,
  changes: readonly GoogleDocsChange[],
): DocsPlanResult {
  const paragraphs = readDocsParagraphs(document)

  if (paragraphs.length === 0) {
    return { ok: false, code: 'unreadable', changeIndex: null }
  }

  const operations: PlannedOperation[] = []
  const matchCounts: number[] = []

  for (const [changeIndex, change] of changes.entries()) {
    const needle = change.type === 'insert_after' ? change.anchor : change.find
    const { matches, strippedMarker } = findMatches(paragraphs, needle)

    if (matches.length === 0) {
      return { ok: false, code: 'not_found', changeIndex }
    }

    const allowsMany = change.type === 'replace' && change.all

    if (matches.length > 1 && !allowsMany) {
      return {
        ok: false,
        code: 'ambiguous',
        changeIndex,
        count: matches.length,
      }
    }

    if (matches.length > GOOGLE_DOCS_REPLACE_ALL_MAX_MATCHES) {
      return {
        ok: false,
        code: 'too_many_matches',
        changeIndex,
        count: matches.length,
      }
    }

    matchCounts.push(matches.length)

    for (const match of matches) {
      if (change.type === 'replace') {
        const replaceWith = strippedMarker
          ? stripMarkdownBlockMarker(change.replaceWith) ?? change.replaceWith
          : change.replaceWith

        operations.push(
          replaceOperation(changeIndex, rangeOf(match), replaceWith),
        )
      } else if (change.type === 'delete') {
        operations.push(replaceOperation(changeIndex, deleteRangeOf(match), ''))
      } else {
        operations.push(
          insertAfterOperation(changeIndex, match.paragraph, change.text),
        )
      }
    }
  }

  for (const [index, operation] of operations.entries()) {
    for (const other of operations.slice(index + 1)) {
      if (overlaps(operation, other)) {
        return {
          ok: false,
          code: 'overlap',
          changeIndex: Math.max(operation.changeIndex, other.changeIndex),
        }
      }
    }
  }

  const ordered = [...operations].sort((first, second) => {
    if (first.tabId !== second.tabId) {
      return (first.tabId ?? '').localeCompare(second.tabId ?? '')
    }

    return second.position - first.position
  })

  return {
    ok: true,
    requests: ordered.flatMap((operation) => {
      return operation.requests
    }),
    matches: matchCounts,
  }
}
