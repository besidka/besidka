import { describe, expect, it } from 'vitest'
import {
  planDocsEdit,
  readDocsParagraphs,
  stripMarkdownBlockMarker,
} from '~~/server/utils/google/docs-edit-plan'

interface RunSpec {
  text: string
  suggested?: 'insert' | 'delete'
  chip?: boolean
}

function paragraph(
  start: number,
  runs: RunSpec[],
  namedStyleType = 'NORMAL_TEXT',
) {
  let cursor = start
  const elements = runs.map((run) => {
    const startIndex = cursor
    const endIndex = cursor + run.text.length

    cursor = endIndex

    if (run.chip) {
      return { startIndex, endIndex, person: { personId: 'p' } }
    }

    return {
      startIndex,
      endIndex,
      textRun: {
        content: run.text,
        ...(run.suggested === 'insert'
          ? { suggestedInsertionIds: ['suggest.a'] }
          : {}),
        ...(run.suggested === 'delete'
          ? { suggestedDeletionIds: ['suggest.b'] }
          : {}),
      },
    }
  })

  return {
    element: {
      startIndex: start,
      endIndex: cursor,
      paragraph: { elements, paragraphStyle: { namedStyleType } },
    },
    end: cursor,
  }
}

function documentOf(paragraphs: Array<{ runs: RunSpec[], style?: string }>) {
  const content: unknown[] = [{ endIndex: 1, sectionBreak: {} }]
  let cursor = 1

  for (const item of paragraphs) {
    const built = paragraph(cursor, item.runs, item.style)

    content.push(built.element)
    cursor = built.end
  }

  return {
    revisionId: 'rev-1',
    tabs: [{
      tabProperties: { tabId: 't.0' },
      documentTab: { body: { content } },
    }],
  }
}

const basic = documentOf([
  { runs: [{ text: 'Pricing\n' }], style: 'HEADING_1' },
  { runs: [{ text: 'The basic plan costs 10 dollars per month.\n' }] },
  { runs: [{ text: 'Привіт 🙂 тест.\n' }] },
  { runs: [{ text: 'Old section.\n' }] },
  { runs: [{ text: 'Final line.\n' }] },
])

describe('readDocsParagraphs', () => {
  it('maps every UTF-16 unit to its document index', () => {
    const paragraphs = readDocsParagraphs(basic)

    expect(paragraphs).toHaveLength(5)
    expect(paragraphs[0]?.startIndex).toBe(1)
    expect(paragraphs[2]?.text).toBe('Привіт 🙂 тест.\n')
    expect(paragraphs[2]?.indexes).toHaveLength(
      'Привіт 🙂 тест.\n'.length,
    )
    expect(paragraphs.at(-1)?.isLastInSegment).toBe(true)
  })

  it('reads a document without tabs', () => {
    const document = { body: basic.tabs[0]?.documentTab.body }

    expect(readDocsParagraphs(document)).toHaveLength(5)
    expect(readDocsParagraphs(document)[0]?.tabId).toBeNull()
  })
})

describe('planDocsEdit', () => {
  it('replaces one unique text with delete then insert', () => {
    const result = planDocsEdit(basic, [{
      type: 'replace',
      find: '10 dollars',
      replaceWith: '12 dollars',
      all: false,
    }])

    expect(result).toEqual({
      ok: true,
      matches: [1],
      requests: [
        {
          deleteContentRange: {
            range: { startIndex: 30, endIndex: 40, tabId: 't.0' },
          },
        },
        {
          insertText: {
            location: { index: 30, tabId: 't.0' },
            text: '12 dollars',
          },
        },
      ],
    })
  })

  it('computes indices after an emoji in UTF-16 units', () => {
    const result = planDocsEdit(basic, [{
      type: 'replace',
      find: 'тест',
      replaceWith: 'test',
      all: false,
    }])

    expect(result.ok).toBe(true)

    if (!result.ok) {
      return
    }

    const start = 52 + 'Привіт 🙂 '.length

    expect(result.requests[0]).toEqual({
      deleteContentRange: {
        range: { startIndex: start, endIndex: start + 4, tabId: 't.0' },
      },
    })
  })

  it('orders requests from the end of the document to its start', () => {
    const result = planDocsEdit(basic, [
      { type: 'replace', find: 'basic', replaceWith: 'base', all: false },
      { type: 'delete', find: 'Old section.' },
    ])

    expect(result.ok).toBe(true)

    if (!result.ok) {
      return
    }

    const starts = result.requests
      .map((request) => {
        const range = (request.deleteContentRange as {
          range?: { startIndex: number }
        } | undefined)?.range

        return range?.startIndex ?? null
      })
      .filter((value): value is number => {
        return value !== null
      })

    expect(starts).toEqual([...starts].sort((first, second) => {
      return second - first
    }))
  })

  it('deletes a whole paragraph with its line break', () => {
    const result = planDocsEdit(basic, [
      { type: 'delete', find: 'Old section.' },
    ])

    expect(result.ok && result.requests).toEqual([{
      deleteContentRange: {
        range: { startIndex: 68, endIndex: 81, tabId: 't.0' },
      },
    }])
  })

  it('keeps the last paragraph mark of a segment', () => {
    const result = planDocsEdit(basic, [
      { type: 'delete', find: 'Final line.' },
    ])

    expect(result.ok && result.requests).toEqual([{
      deleteContentRange: {
        range: { startIndex: 81, endIndex: 92, tabId: 't.0' },
      },
    }])
  })

  it('inserts after a heading as normal text', () => {
    const result = planDocsEdit(basic, [
      { type: 'insert_after', anchor: 'Pricing', text: 'New intro.' },
    ])

    expect(result.ok && result.requests).toEqual([
      {
        insertText: {
          location: { index: 8, tabId: 't.0' },
          text: '\nNew intro.',
        },
      },
      {
        updateParagraphStyle: {
          range: { startIndex: 9, endIndex: 19, tabId: 't.0' },
          paragraphStyle: { namedStyleType: 'NORMAL_TEXT' },
          fields: 'namedStyleType',
        },
      },
    ])
  })

  it('matches a heading quoted with its Markdown marker', () => {
    const plain = planDocsEdit(basic, [
      { type: 'insert_after', anchor: 'Pricing', text: 'New intro.' },
    ])
    const marked = planDocsEdit(basic, [
      { type: 'insert_after', anchor: '# Pricing', text: 'New intro.' },
    ])

    expect(marked).toEqual(plain)
  })

  it('drops the marker from both sides of a marked replace', () => {
    const result = planDocsEdit(basic, [
      { type: 'replace', find: '## Pricing', replaceWith: '## Prices' },
    ])

    expect(result.ok && result.requests[1]).toEqual({
      insertText: { location: { index: 1, tabId: 't.0' }, text: 'Prices' },
    })
  })

  it('matches a stripped quote only at the start of a paragraph', () => {
    expect(planDocsEdit(basic, [
      { type: 'delete', find: '- plan costs' },
    ])).toEqual({ ok: false, code: 'not_found', changeIndex: 0 })
    expect(planDocsEdit(basic, [
      { type: 'delete', find: '1. Old section.' },
    ])).toMatchObject({ ok: true })
  })

  it('refuses a missing text and names the change', () => {
    expect(planDocsEdit(basic, [
      { type: 'delete', find: 'Final line.' },
      { type: 'delete', find: 'Nowhere' },
    ])).toEqual({ ok: false, code: 'not_found', changeIndex: 1 })
  })

  it('refuses a text found more than once without all', () => {
    expect(planDocsEdit(basic, [
      { type: 'replace', find: 'e', replaceWith: 'E', all: false },
    ])).toMatchObject({ ok: false, code: 'ambiguous', changeIndex: 0 })
  })

  it('replaces every match with all', () => {
    const document = documentOf([
      { runs: [{ text: 'cat and cat\n' }] },
      { runs: [{ text: 'a cat\n' }] },
    ])
    const result = planDocsEdit(document, [
      { type: 'replace', find: 'cat', replaceWith: 'dog', all: true },
    ])

    expect(result.ok && result.matches).toEqual([3])
    expect(result.ok && result.requests).toHaveLength(6)
  })

  it('refuses two changes on the same text', () => {
    expect(planDocsEdit(basic, [
      { type: 'replace', find: 'Old section', replaceWith: 'X', all: false },
      { type: 'delete', find: 'Old section.' },
    ])).toMatchObject({ ok: false, code: 'overlap' })
  })

  it('never matches text inside a pending suggestion', () => {
    const document = documentOf([
      {
        runs: [
          { text: 'Price is ' },
          { text: '12', suggested: 'insert' },
          { text: '10', suggested: 'delete' },
          { text: ' now.\n' },
        ],
      },
    ])

    expect(planDocsEdit(document, [
      { type: 'replace', find: '10', replaceWith: '11', all: false },
    ])).toMatchObject({ ok: false, code: 'not_found' })
    expect(planDocsEdit(document, [
      { type: 'replace', find: 'is 1', replaceWith: 'was 1', all: false },
    ])).toMatchObject({ ok: false, code: 'not_found' })
    expect(planDocsEdit(document, [
      { type: 'replace', find: 'now', replaceWith: 'today', all: false },
    ])).toMatchObject({ ok: true })
  })

  it('never matches across a smart chip', () => {
    const document = documentOf([
      { runs: [{ text: 'Owner: ' }, { text: 'x', chip: true }, { text: '\n' }] },
    ])

    expect(planDocsEdit(document, [
      { type: 'replace', find: 'Owner: x', replaceWith: 'Y', all: false },
    ])).toMatchObject({ ok: false, code: 'not_found' })
  })

  it('falls back to matching curly quotes and no-break spaces', () => {
    const document = documentOf([
      { runs: [{ text: 'It’s done.\n' }] },
    ])

    expect(planDocsEdit(document, [
      { type: 'replace', find: 'It\'s done', replaceWith: 'Done', all: false },
    ])).toMatchObject({ ok: true, matches: [1] })
  })

  it('searches table cells and child tabs', () => {
    const cell = paragraph(5, [{ text: 'In a cell.\n' }])
    const child = paragraph(1, [{ text: 'Child tab text.\n' }])
    const document = {
      tabs: [{
        tabProperties: { tabId: 't.0' },
        documentTab: {
          body: {
            content: [{
              startIndex: 2,
              endIndex: 20,
              table: {
                tableRows: [{ tableCells: [{ content: [cell.element] }] }],
              },
            }],
          },
        },
        childTabs: [{
          tabProperties: { tabId: 't.1' },
          documentTab: { body: { content: [child.element] } },
        }],
      }],
    }

    expect(planDocsEdit(document, [
      { type: 'replace', find: 'cell', replaceWith: 'box', all: false },
      { type: 'replace', find: 'Child', replaceWith: 'Kid', all: false },
    ])).toMatchObject({ ok: true, matches: [1, 1] })
  })

  it('reports an unreadable document', () => {
    expect(planDocsEdit({}, [
      { type: 'delete', find: 'x' },
    ])).toEqual({ ok: false, code: 'unreadable', changeIndex: null })
  })

  it('keeps the newline before a table when a whole paragraph goes', () => {
    const document = {
      revisionId: 'rev-1',
      body: {
        content: [
          { endIndex: 1, sectionBreak: {} },
          {
            startIndex: 1,
            endIndex: 7,
            paragraph: {
              elements: [{
                startIndex: 1,
                endIndex: 7,
                textRun: { content: 'Above\n' },
              }],
            },
          },
          { startIndex: 7, endIndex: 20, table: { tableRows: [] } },
        ],
      },
    }

    const plan = planDocsEdit(document, [{ type: 'delete', find: 'Above' }])

    expect(plan.ok && plan.requests[0]).toMatchObject({
      deleteContentRange: { range: { startIndex: 1, endIndex: 6 } },
    })
  })
})

describe('stripMarkdownBlockMarker', () => {
  it('strips one heading or list marker and nothing else', () => {
    expect(stripMarkdownBlockMarker('# Section A')).toBe('Section A')
    expect(stripMarkdownBlockMarker('### Section A')).toBe('Section A')
    expect(stripMarkdownBlockMarker('- item')).toBe('item')
    expect(stripMarkdownBlockMarker('* item')).toBe('item')
    expect(stripMarkdownBlockMarker('12. item')).toBe('item')
    expect(stripMarkdownBlockMarker('Section A')).toBeNull()
    expect(stripMarkdownBlockMarker('#hashtag')).toBeNull()
    expect(stripMarkdownBlockMarker('- ')).toBeNull()
  })
})
