import type {
  Block,
  DocumentSpec,
  ListItem,
  Run,
} from '@besidka/doc-renderer/spec'
import {
  SPEC_LIMITS,
  estimatePages,
  isAllowedHyperlink,
} from '@besidka/doc-renderer/spec'
import type {
  List,
  ListItem as MarkdownListItem,
  PhrasingContent,
  RootContent,
  Table,
} from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { gfm } from 'micromark-extension-gfm'
import type {
  ResearchReportContent,
  ResearchReportSource,
} from './report-content'
import {
  describeReportOrigin,
  shortenTitle,
  withoutControlCharacters,
} from './report-content'

export type ResearchDocumentFormat = 'pdf' | 'docx'

type RunStyle = Omit<Run, 'text'>

/** Room for the title, the theme and the note about a cut. */
const SPEC_RESERVE_CHARACTERS = 2000
/** Above this the sources would leave too little room for the report. */
const SOURCES_MAX_CHARACTERS = 80_000
const CUT_NOTE = 'The report is longer than a document can be, so its end is '
  + 'missing here. Read it in full in the chat.'

const LINE_BREAK_TAG = /^<br\s*\/?>$/i

function toChunks<Item>(items: readonly Item[], size: number): Item[][] {
  return Array.from({ length: Math.ceil(items.length / size) }, (_, index) => {
    return items.slice(index * size, (index + 1) * size)
  })
}

function toRuns(text: string, style: RunStyle = {}): Run[] {
  const clean = withoutControlCharacters(text)
  const runs: Run[] = []

  for (let start = 0; start < clean.length; start += SPEC_LIMITS.runTextMax) {
    runs.push({
      ...style,
      text: clean.slice(start, start + SPEC_LIMITS.runTextMax),
    })
  }

  return runs
}

/** A number of a source keeps its brackets, because a file has no chips. */
function toLinkLabel(text: string): string {
  return /^\d+$/.test(text) ? `[${text}]` : text
}

function inlineRuns(
  nodes: readonly PhrasingContent[],
  style: RunStyle = {},
): Run[] {
  return nodes.flatMap((node): Run[] => {
    switch (node.type) {
      case 'text':
        return toRuns(node.value, style)
      case 'html':
        return toRuns(
          LINE_BREAK_TAG.test(node.value) ? '\n' : node.value,
          style,
        )
      case 'delete':
        return [
          ...toRuns('~~', style),
          ...inlineRuns(node.children, style),
          ...toRuns('~~', style),
        ]
      case 'footnoteReference':
        return toRuns(`[^${node.label ?? node.identifier}]`, style)
      case 'inlineCode':
        return toRuns(node.value, { ...style, code: true })
      case 'strong':
        return inlineRuns(node.children, { ...style, bold: true })
      case 'emphasis':
        return inlineRuns(node.children, { ...style, italic: true })
      case 'break':
        return toRuns('\n', style)
      case 'image':
        return toRuns(node.alt ?? '', style)
      case 'link': {
        const text = inlineRuns(node.children)
          .map(run => run.text)
          .join('')
        const label = toLinkLabel(text.trim() || node.url)

        return toRuns(label, isAllowedHyperlink(node.url)
          ? { ...style, link: { href: node.url } }
          : style)
      }
      default:
        return 'children' in node ? inlineRuns(node.children, style) : []
    }
  })
}

/** The text of blocks that stand where the document allows only text. */
function flattenBlocks(nodes: readonly RootContent[]): Run[] {
  const lines = nodes.flatMap((node): Run[][] => {
    if (node.type === 'list') {
      return node.children.map((item, index) => {
        return [
          ...toRuns(node.ordered ? toItemNumber(node, index) : '• '),
          ...flattenBlocks(item.children),
        ]
      })
    }

    if (node.type === 'table') {
      return node.children.map((row) => {
        return row.children.flatMap((cell, index) => {
          return [
            ...(index > 0 ? toRuns(' | ') : []),
            ...inlineRuns(cell.children),
          ]
        })
      })
    }

    if (node.type === 'code') {
      return [toRuns(node.value, { code: true })]
    }

    if (node.type === 'blockquote') {
      return [flattenBlocks(node.children)]
    }

    if (node.type === 'paragraph' || node.type === 'heading') {
      return [inlineRuns(node.children)]
    }

    return node.type === 'html' ? [toRuns(node.value)] : []
  }).filter(runs => runs.length > 0)

  return lines.flatMap((runs, index) => {
    return index > 0 ? [...toRuns('\n'), ...runs] : runs
  })
}

function toItemNumber(list: List, index: number): string {
  return `${(list.start ?? 1) + index}. `
}

function getNestedLists(item: MarkdownListItem): List[] {
  return item.children.filter(child => child.type === 'list')
}

/** A list that counts from 1 and holds only such lists. */
function isPlainOrderedList(list: List): boolean {
  return Boolean(list.ordered)
    && (list.start ?? 1) === 1
    && list.children.flatMap(getNestedLists).every(isPlainOrderedList)
}

/**
 * The lists that count on after a paragraph or a table stood between them, as
 * the steps of a guide often do.
 */
function findSplitLists(nodes: readonly RootContent[]): ReadonlySet<List> {
  const split = new Set<List>()
  let previous: List | null = null

  for (const node of nodes) {
    if (node.type === 'heading') {
      previous = null
    }

    if (node.type !== 'list' || !node.ordered) {
      continue
    }

    const start = node.start ?? 1

    if (
      previous
      && start === (previous.start ?? 1) + previous.children.length
    ) {
      split.add(previous)
      split.add(node)
    }

    previous = node
  }

  return split
}

/**
 * The items of a list. In a list of bullets the document has bullets on all
 * levels, so the numbers of an ordered list inside it become text.
 */
function toListItems(
  list: List,
  isInOrderedBlock: boolean,
  depth = 1,
): ListItem[] {
  const canNest = depth < SPEC_LIMITS.listDepthMax

  return list.children.flatMap((item, index) => {
    const nested = canNest ? getNestedLists(item) : []
    const own = item.children.filter((child) => {
      return child.type !== 'list' || !canNest
    })
    const number = list.ordered && !isInOrderedBlock
      ? toRuns(toItemNumber(list, index))
      : []
    const runs = [...number, ...flattenBlocks(own)]
      .slice(0, SPEC_LIMITS.paragraphRunsMax)
    const children = nested
      .flatMap(child => toListItems(child, isInOrderedBlock, depth + 1))
      .slice(0, SPEC_LIMITS.listItemsMax)

    if (runs.length === 0 && children.length === 0) {
      return []
    }

    return [{
      runs: runs.length > 0 ? runs : [{ text: ' ' }],
      ...(children.length > 0 ? { children } : {}),
    }]
  })
}

/**
 * A list of a document always counts from 1 and has one kind of marker for
 * all its levels. An ordered list that needs more becomes paragraphs that
 * start with their number.
 */
function toListBlocks(list: List, isSplit = false): Block[] {
  if (list.ordered && (isSplit || !isPlainOrderedList(list))) {
    return list.children.flatMap((item, index) => [
      ...toParagraphs([
        ...toRuns(toItemNumber(list, index)),
        ...flattenBlocks(item.children.filter(child => child.type !== 'list')),
      ]),
      ...getNestedLists(item).flatMap(child => toListBlocks(child)),
    ])
  }

  const isOrdered = Boolean(list.ordered)

  return toChunks(toListItems(list, isOrdered), SPEC_LIMITS.listItemsMax)
    .map((items) => {
      return { type: 'list', ordered: isOrdered, items }
    })
}

function toTableBlocks(table: Table): Block[] {
  const [header, ...body] = table.children

  if (!header || header.children.length > SPEC_LIMITS.tableColumnsMax) {
    return toParagraphs(flattenBlocks([table]))
  }

  const columns = header.children.map((cell, index) => {
    const text = inlineRuns(cell.children)
      .map(run => run.text)
      .join('')
      .slice(0, SPEC_LIMITS.runTextMax)
    const align = table.align?.[index]

    return { text: text || ' ', ...(align ? { align } : {}) }
  })
  const rows = body.map((row) => {
    return columns.map((_column, index) => {
      return inlineRuns(row.children[index]?.children ?? [])
        .slice(0, SPEC_LIMITS.tableCellRunsMax)
    })
  })

  if (rows.length === 0) {
    return toParagraphs(flattenBlocks([table]))
  }

  return toChunks(rows, SPEC_LIMITS.tableRowsMax).map((chunk) => {
    return { type: 'table', header: true, columns, rows: chunk }
  })
}

function toParagraphs(runs: Run[]): Block[] {
  return toChunks(runs, SPEC_LIMITS.paragraphRunsMax).map((chunk) => {
    return { type: 'paragraph', runs: chunk }
  })
}

function toBlocks(node: RootContent): Block[] {
  switch (node.type) {
    case 'heading': {
      const text = inlineRuns(node.children)
        .map(run => run.text)
        .join('')
        .trim()

      return text
        ? [{
          type: 'heading',
          level: Math.min(node.depth, 4),
          text: shortenTitle(text, SPEC_LIMITS.headingTextMax),
        }]
        : []
    }
    case 'paragraph':
      return toParagraphs(inlineRuns(node.children))
    case 'list':
      return toListBlocks(node)
    case 'footnoteDefinition':
      return toParagraphs([
        ...toRuns(`[^${node.label ?? node.identifier}]: `),
        ...flattenBlocks(node.children),
      ])
    case 'table':
      return toTableBlocks(node)
    case 'blockquote':
      return toChunks(
        flattenBlocks(node.children),
        SPEC_LIMITS.paragraphRunsMax,
      ).map((runs) => {
        return { type: 'quote', runs }
      })
    case 'code':
      return toRuns(node.value).map(({ text }) => {
        return { type: 'code', text }
      })
    case 'html':
      return toParagraphs(toRuns(node.value))
    default:
      return []
  }
}

function toSourceItem(
  { title, url }: ResearchReportSource,
  hasAddress: boolean,
): ListItem {
  const link = isAllowedHyperlink(url) ? { link: { href: url } } : {}
  const isTitled = title !== url
  const label = toRuns(
    shortenTitle(title, SPEC_LIMITS.titleMax),
    isTitled && hasAddress ? {} : link,
  )

  return {
    runs: isTitled && hasAddress
      ? [...label, ...toRuns('\n'), ...toRuns(url, link)]
      : label,
  }
}

/** Very long addresses stay only behind the titles, so that all sources fit. */
function toSourceBlocks(report: ResearchReportContent): Block[] {
  if (report.sources.length === 0) {
    return []
  }

  const full = report.sources.map(source => toSourceItem(source, true))
  const items = JSON.stringify(full).length > SOURCES_MAX_CHARACTERS
    ? report.sources.map(source => toSourceItem(source, false))
    : full

  return [
    { type: 'heading', level: 2, text: 'Sources' },
    ...toChunks(items, SPEC_LIMITS.listItemsMax).map((chunk): Block => {
      return { type: 'list', ordered: true, items: chunk }
    }),
  ]
}

/**
 * Keeps the start of a report that is over a limit of a document. The sources
 * always stay, because the numbers in the text point at them.
 */
function fitBody(body: Block[], rest: Block[]): Block[] {
  const budget = SPEC_LIMITS.serializedMax - SPEC_RESERVE_CHARACTERS
  let characters = JSON.stringify(rest).length
  let count = 0

  for (const block of body) {
    characters += JSON.stringify(block).length + 1

    if (characters > budget) {
      break
    }

    count += 1
  }

  while (
    count > 0
    && estimatePages([...body.slice(0, count), ...rest])
    >= SPEC_LIMITS.estimatedPagesMax
  ) {
    count -= Math.max(1, Math.floor(count / 20))
  }

  return count === body.length
    ? body
    : [
      ...body.slice(0, count),
      { type: 'paragraph', runs: [{ text: CUT_NOTE, italic: true }] },
    ]
}

/**
 * Turns a report into the spec of a document, by code only. The Markdown comes
 * from a model, so it becomes text and known blocks: no image is loaded, no
 * HTML is kept, and only links with an allowed protocol stay links.
 */
export function researchReportToDocumentSpec(
  report: ResearchReportContent,
  format: ResearchDocumentFormat,
  createdAt: Date,
): DocumentSpec {
  const { children } = fromMarkdown(report.text, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  })
  const nodes = report.hasTitleHeading ? children.slice(1) : children
  const splitLists = findSplitLists(nodes)
  const body = nodes.flatMap((node) => {
    return node.type === 'list'
      ? toListBlocks(node, splitLists.has(node))
      : toBlocks(node)
  })
  const intro: Block[] = [
    {
      type: 'heading',
      level: 1,
      text: shortenTitle(report.title, SPEC_LIMITS.headingTextMax),
    },
    {
      type: 'paragraph',
      runs: [{ text: describeReportOrigin(report, createdAt), italic: true }],
    },
  ]
  const sources = toSourceBlocks(report)
  const common = {
    specVersion: 1 as const,
    title: shortenTitle(report.title, SPEC_LIMITS.titleMax),
    blocks: [...intro, ...fitBody(body, [...intro, ...sources]), ...sources],
  }

  return format === 'pdf'
    ? { ...common, format, pageSize: 'A4' }
    : { ...common, format }
}
