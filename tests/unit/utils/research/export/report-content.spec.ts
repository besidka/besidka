// @vitest-environment node
import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'
import { parseDocumentSpec } from '@besidka/doc-renderer/spec'
import {
  researchReportToArtifact,
} from '../../../../../server/utils/research/export/report-artifact'
import {
  readResearchReport,
  shortenTitle,
} from '../../../../../server/utils/research/export/report-content'
import {
  researchReportToDocumentSpec,
} from '../../../../../server/utils/research/export/report-document'

const CREATED_AT = new Date('2026-12-25T08:00:00Z')

function createParts(
  text: string,
  sources: { url: string, title?: string }[] = [
    { url: 'https://example.com/a', title: 'First [source]' },
    { url: 'http://example.org/b_(c)' },
  ],
): UIMessage['parts'] {
  return [
    { type: 'text', text },
    ...sources.map((source, index) => ({
      type: 'source-url',
      sourceId: String(index + 1),
      ...source,
    })),
    {
      type: 'data-research',
      data: {
        provider: 'anthropic',
        level: 'quick',
        modelId: 'some-model',
      },
    },
  ] as UIMessage['parts']
}

function readReport(...input: Parameters<typeof createParts>) {
  return readResearchReport(createParts(...input))!
}

function toBlocks(text: string, sources: { url: string }[] = []) {
  const parsed = parseDocumentSpec(researchReportToDocumentSpec(
    readReport(text, sources),
    'docx',
    CREATED_AT,
  ))

  if (!parsed.ok || parsed.spec.format !== 'docx') {
    throw new Error(JSON.stringify(parsed))
  }

  return parsed.spec.blocks.slice(2)
}

describe('research report export', () => {
  describe('readResearchReport', () => {
    it('ignores a message that is not a report', () => {
      expect(readResearchReport([{ type: 'text', text: 'Hi' }])).toBeNull()
    })

    it('takes the title from the first heading', () => {
      const report = readReport('# The **big** plan [1](https://a.com)\n\nText')

      expect(report.title).toBe('The big plan 1')
      expect(report.hasTitleHeading).toBe(true)
    })

    it('has a title for a report without headings', () => {
      const report = readReport('Only text')

      expect(report.title).toBe('Research report')
      expect(report.hasTitleHeading).toBe(false)
    })

    it('takes only a title that starts the report', () => {
      const parts = createParts('Intro\n\n## Findings\n\nText')
      const code = createParts('```sh\n# install\n```')

      expect(readResearchReport(parts, ' Solar\u0007 plan ')).toMatchObject({
        title: 'Solar plan',
        hasTitleHeading: false,
      })
      expect(readResearchReport(code)!.title).toBe('Research report')
      expect(readReport('## Findings\n\nText').title).toBe('Research report')
    })

    it('leaves control characters out of the title', () => {
      const report = readReport('# The\u0007 plan\n\nText')

      expect(report.title).toBe('The plan')
      expect(parseDocumentSpec(
        researchReportToDocumentSpec(report, 'pdf', CREATED_AT),
      ).ok).toBe(true)
    })

    it('shortens a title at a word', () => {
      expect(shortenTitle('one two three four', 12)).toBe('one two…')
      expect(shortenTitle('short', 12)).toBe('short')
    })
  })

  describe('artifact', () => {
    it('adds the origin and the sources to the report', () => {
      const { title, content } = researchReportToArtifact(
        readReport('# Plan\n\nText [1](https://example.com/a).'),
        CREATED_AT,
      )

      expect(title).toBe('Plan')
      expect(content).toBe([
        '# Plan',
        '*Written by AI (some-model) in Besidka on 2026-12-25. '
        + 'Check the sources before you rely on it.*',
        'Text [1](https://example.com/a).',
        '## Sources\n\n'
        + '1. [First \\[source\\]](https://example.com/a)\n'
        + '2. [http://example.org/b\\_(c)](http://example.org/b_%28c%29)',
      ].join('\n\n'))
    })

    it('adds the title to a report without headings', () => {
      const { content } = researchReportToArtifact(
        readReport('Only text', []),
        CREATED_AT,
      )

      expect(content.startsWith('# Research report\n\n*Written')).toBe(true)
      expect(content.endsWith('Only text')).toBe(true)
    })
  })

  describe('document', () => {
    it('makes a valid spec for both formats', () => {
      const report = readReport('# План дослідження\n\nТекст')

      for (const format of ['pdf', 'docx'] as const) {
        const parsed = parseDocumentSpec(
          researchReportToDocumentSpec(report, format, CREATED_AT),
        )

        expect(parsed).toMatchObject({
          ok: true,
          spec: { format, title: 'План дослідження' },
        })
      }
    })

    it('keeps headings, emphasis and citations', () => {
      expect(toBlocks(
        '# Plan\n\n## Part\n\nA **bold** claim [1](https://example.com/a) '
        + 'and [2](http://example.org).',
      )).toEqual([
        { type: 'heading', level: 2, text: 'Part' },
        {
          type: 'paragraph',
          runs: [
            { text: 'A ' },
            { text: 'bold', bold: true },
            { text: ' claim ' },
            { text: '[1]', link: { href: 'https://example.com/a' } },
            { text: ' and ' },
            { text: '[2]' },
            { text: '.' },
          ],
        },
      ])
    })

    it('keeps tables with the alignment of the columns', () => {
      expect(toBlocks('| A | B |\n|---|--:|\n| x | 1 |\n| y |')).toEqual([{
        type: 'table',
        header: true,
        columns: [{ text: 'A' }, { text: 'B', align: 'right' }],
        rows: [
          [[{ text: 'x' }], [{ text: '1' }]],
          [[{ text: 'y' }], []],
        ],
      }])
    })

    it('flattens a list that is deeper than a document allows', () => {
      const [list] = toBlocks(
        '- one\n  - two\n    - three\n      - four',
      )

      expect(list).toEqual({
        type: 'list',
        ordered: false,
        items: [{
          runs: [{ text: 'one' }],
          children: [{
            runs: [{ text: 'two' }],
            children: [{
              runs: [
                { text: 'three' },
                { text: '\n' },
                { text: '• ' },
                { text: 'four' },
              ],
            }],
          }],
        }],
      })
    })

    it('keeps the numbers of steps that text stands between', () => {
      const blocks = toBlocks([
        '1. **Fill**',
        'Use cold water.',
        '2. **Boil**',
        '| A |\n|---|\n| x |',
        '3. **Rinse**',
        '## Next',
        '1. First\n2. Second',
      ].join('\n\n'))

      expect(blocks.map(({ type }) => type)).toEqual([
        'paragraph',
        'paragraph',
        'paragraph',
        'table',
        'paragraph',
        'heading',
        'list',
      ])
      expect(blocks[0]).toEqual({
        type: 'paragraph',
        runs: [{ text: '1. ' }, { text: 'Fill', bold: true }],
      })
      expect(blocks[2]).toMatchObject({ runs: [{ text: '2. ' }, {}] })
      expect(blocks[4]).toMatchObject({ runs: [{ text: '3. ' }, {}] })
    })

    it('keeps the first number of a list', () => {
      expect(toBlocks('4. Four\n5. Five')).toEqual([
        { type: 'paragraph', runs: [{ text: '4. ' }, { text: 'Four' }] },
        { type: 'paragraph', runs: [{ text: '5. ' }, { text: 'Five' }] },
      ])
    })

    it('keeps both kinds of markers in a mixed list', () => {
      expect(toBlocks('- Plan\n  1. One\n  2. Two')).toEqual([{
        type: 'list',
        ordered: false,
        items: [{
          runs: [{ text: 'Plan' }],
          children: [
            { runs: [{ text: '1. ' }, { text: 'One' }] },
            { runs: [{ text: '2. ' }, { text: 'Two' }] },
          ],
        }],
      }])
      expect(toBlocks('1. Plan\n   - One\n2. Next')).toEqual([
        { type: 'paragraph', runs: [{ text: '1. ' }, { text: 'Plan' }] },
        { type: 'list', ordered: false, items: [{ runs: [{ text: 'One' }] }] },
        { type: 'paragraph', runs: [{ text: '2. ' }, { text: 'Next' }] },
      ])
    })

    it('breaks the line at a line break tag', () => {
      expect(toBlocks(
        '| A |\n|---|\n| Cheap<br>Strong smell |',
      )).toMatchObject([{
        rows: [[[
          { text: 'Cheap' },
          { text: '\n' },
          { text: 'Strong smell' },
        ]]],
      }])
    })

    it('keeps struck-through text and footnotes readable', () => {
      const text = JSON.stringify(toBlocks(
        'Old ~~5~~ is 7[^1].\n\n[^1]: From the second table.',
      ))

      expect(text).toContain('~~')
      expect(text).toContain('[^1]')
      expect(text).toContain('From the second table.')
    })

    it('keeps no image and no HTML, only their text', () => {
      const serialized = JSON.stringify(toBlocks(
        '![A chart](https://example.com/a.png)\n\n<b>Bold</b> text\n\n'
        + '[Run](javascript:alert(1))',
      ))

      expect(serialized).not.toContain('a.png')
      expect(serialized).not.toContain('"href"')
      expect(serialized).toContain('A chart')
    })

    it('lists every source with its address', () => {
      const parsed = parseDocumentSpec(researchReportToDocumentSpec(
        readReport('# Plan\n\nText'),
        'pdf',
        CREATED_AT,
      ))

      expect(parsed.ok && 'blocks' in parsed.spec
        ? parsed.spec.blocks.slice(-2)
        : null).toEqual([
        { type: 'heading', level: 2, text: 'Sources' },
        {
          type: 'list',
          ordered: true,
          items: [
            {
              runs: [
                { text: 'First [source]' },
                { text: '\n' },
                {
                  text: 'https://example.com/a',
                  link: { href: 'https://example.com/a' },
                },
              ],
            },
            { runs: [{ text: 'http://example.org/b_(c)' }] },
          ],
        },
      ])
    })

    it('keeps every source when the addresses are very long', () => {
      const sources = Array.from({ length: 200 }, (_, index) => ({
        url: `https://example.com/${index}/${'a'.repeat(900)}`,
        title: `Source ${index}`,
      }))
      const parsed = parseDocumentSpec(researchReportToDocumentSpec(
        readReport('# Plan\n\nText', sources),
        'pdf',
        CREATED_AT,
      ))

      expect(parsed.ok).toBe(true)

      const serialized = JSON.stringify(parsed)

      expect(serialized).toContain(sources[199]!.url)
      expect(serialized).toContain('Source 199')
    })

    it('cuts a report that is over the limits and keeps the sources', () => {
      const text = `# Plan\n\n${'Long text. '.repeat(40)}\n\n`.concat(
        `${'Word '.repeat(300)}\n\n`.repeat(400),
      )
      const sources = Array.from({ length: 200 }, (_, index) => ({
        url: `https://example.com/${index}/${'path/'.repeat(20)}`,
        title: `Source ${index}`,
      }))
      const parsed = parseDocumentSpec(researchReportToDocumentSpec(
        readReport(text, sources),
        'docx',
        CREATED_AT,
      ))

      expect(parsed.ok).toBe(true)

      const serialized = JSON.stringify(parsed)

      expect(serialized).toContain('its end is missing here')
      expect(serialized).toContain('Source 199')
    })
  })
})
