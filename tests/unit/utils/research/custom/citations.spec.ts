import { describe, expect, it } from 'vitest'
import {
  finishResearchReport,
  mergeResearchNotes,
} from '~~/server/utils/research/custom/citations'

const sources = [
  { number: 1, url: 'https://a.example/one', title: 'One' },
  { number: 2, url: 'https://b.example/two_(x)', title: '' },
  { number: 3, url: 'https://c.example/three', title: 'Three' },
]

describe('mergeResearchNotes', () => {
  it('counts a page once when two segments found it', () => {
    const merged = mergeResearchNotes([
      {
        title: 'First',
        notes: 'Alpha [S1]. Beta [S2; S1]. Gamma [S9].',
        sources: [
          { id: 'S1', url: 'https://www.a.example/one/', title: 'One' },
          { id: 'S2', url: 'https://b.example/two', title: 'Two' },
          { id: 'S3', url: 'https://unused.example', title: 'Unused' },
        ],
      },
      {
        title: 'Second',
        notes: 'Delta [s1].',
        sources: [{
          id: 'S1',
          url: 'https://a.example/one?utm_source=x',
          title: 'One',
        }],
      },
    ])

    expect(merged.parts).toEqual([
      { title: 'First', notes: 'Alpha [1]. Beta [2][1]. Gamma .' },
      { title: 'Second', notes: 'Delta [1].' },
    ])
    expect(merged.sources.map(source => source.number)).toEqual([1, 2])
  })
})

describe('marks from the pages', () => {
  it('drops the footnote numbers of a page and reads ranges', () => {
    const merged = mergeResearchNotes([{
      title: 'First',
      notes: 'Copied.[3][4, 5] Found [S1-S2]. Both [S1, 2].',
      sources: [
        { id: 'S1', url: 'https://a.example', title: 'One' },
        { id: 'S2', url: 'https://b.example', title: 'Two' },
      ],
    }])

    expect(merged.parts[0]!.notes).toBe('Copied. Found [1][2]. Both [1][2].')
  })
})

describe('finishResearchReport', () => {
  it('reads a report that came as one block of code', () => {
    for (const fence of ['```markdown', '```md', '```']) {
      const report = finishResearchReport(
        `${fence}\n# Title\n\nFact [1].\n\n\`\`\`js\na[1]\n\`\`\`\n\`\`\``,
        sources,
      )

      expect(report.text).toBe(
        '# Title\n\nFact [1](https://a.example/one).\n\n```js\na[1]\n```',
      )
    }
  })

  it('reads a range of sources', () => {
    const report = finishResearchReport('Fact [1-3]. Not one [2-900].', sources)

    expect(report.sources).toHaveLength(3)
    expect(report.text).not.toContain('900')
  })

  it('finds a page whose address ends a sentence', () => {
    expect(finishResearchReport('See https://a.example/one.', sources).text)
      .toBe('See [1](https://a.example/one).')
  })

  it('does not take inch marks for a quote', () => {
    const text = `A 5" pipe ${'and more '.repeat(30)}a 7" pipe.`

    expect(finishResearchReport(text, sources).text).toBe(text)
  })

  it('numbers the sources in the order of the text', () => {
    const report = finishResearchReport('B [3]. A [1][3], C[2, 1].', sources)

    expect(report.text).toBe(
      'B [1](https://c.example/three). '
      + 'A [2](https://a.example/one) [1](https://c.example/three), '
      + 'C [3](https://b.example/two_%28x%29) [2](https://a.example/one).',
    )
    expect(report.sources).toEqual([
      { sourceId: '1', url: 'https://c.example/three', title: 'Three' },
      { sourceId: '2', url: 'https://a.example/one', title: 'One' },
      {
        sourceId: '3',
        url: 'https://b.example/two_(x)',
        title: 'b.example',
      },
    ])
  })

  it('removes marks and addresses that no search returned', () => {
    const report = finishResearchReport(
      'Fact [7]. See [this](https://evil.example/?q=1) or '
      + 'https://evil.example/2 now. ![x](https://evil.example/p.png)',
      sources,
    )

    expect(report.text).not.toContain('evil.example')
    expect(report.text).toContain('See this or')
    expect(report.sources).toEqual([])
  })

  it('removes the ids of the notes', () => {
    const report = finishResearchReport(
      'One figure [S15]. Another [S1, 2] and [S3](https://c.example/three).',
      sources,
    )

    expect(report.text)
      .toBe('One figure. Another and [1](https://c.example/three).')
  })

  it('turns a link to a known page into its number', () => {
    const report = finishResearchReport(
      'See [the study](https://a.example/one).',
      sources,
    )

    expect(report.text).toBe('See the study [1](https://a.example/one).')
  })

  it('leaves code alone', () => {
    const text = 'Use `rows[1]`:\n\n```js\nrows[1] = "https://x.example"\n```'

    expect(finishResearchReport(text, sources).text).toBe(text)
  })

  it('cuts a quote after 25 words', () => {
    const words = Array.from({ length: 40 }, (_value, index) => `w${index}`)
    const { text } = finishResearchReport(
      `He said “${words.join(' ')}” [1] and "short one".`,
      sources,
    )

    expect(text).toContain('w24…”')
    expect(text).not.toContain('w25')
    expect(text).toContain('"short one"')
  })
})
