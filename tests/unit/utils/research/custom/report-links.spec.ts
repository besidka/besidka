import { describe, expect, it } from 'vitest'
import { parseMarkdown } from '@nuxtjs/mdc/runtime'
import {
  finishResearchReport,
} from '~~/server/utils/research/custom/citations'

const KNOWN = 'https://a.example/one'

const sources = [{ number: 1, url: KNOWN, title: 'One' }]

interface ParsedNode {
  props?: Record<string, unknown>
  children?: ParsedNode[]
}

function collectAddresses(node: ParsedNode): string[] {
  const { href, src } = node.props ?? {}

  return [href, src]
    .filter(address => address !== undefined)
    .map(String)
    .concat((node.children ?? []).flatMap(collectAddresses))
}

/** Both ways in which the app reads Markdown: with components and without. */
async function readAddresses(text: string): Promise<string[]> {
  const addresses = await Promise.all([false, undefined].map(async (mdc) => {
    const { body } = await parseMarkdown(text, {
      highlight: false,
      ...(mdc === false
        ? { remark: { plugins: { 'remark-mdc': false } } }
        : {}),
    })

    return collectAddresses(body as ParsedNode)
  }))

  return addresses.flat()
}

const ATTACKS = [
  'www.evil.example/x',
  '_www.evil.example_',
  'HTTPS://evil.example/x',
  'Http://evil.example',
  'https&#58;//evil.example/x',
  'https&#x3A;//evil.example/x',
  'https&amp;colon;//evil.example/x',
  'www&period;evil.example',
  'https\\://evil.example/x',
  'www\\.evil.example',
  '<https://evil.example>',
  'ht<https://b.example>tps://evil.example/x',
  '[click](//evil.example)',
  '[cli\nck](//evil.example)',
  '[a [b]](//evil.example)',
  '[click](<//evil.example/a b>)',
  '[click][r]\n\n[r]: //evil.example/login',
  '[click][r]\n\n[r]: https&#58;//evil.example/login',
  '![x][r]\n\n> [r]: //evil.example/p.png?d=secret',
  'Note[^1]\n\n[^1]: www.evil.example',
  '<a href="//evil.example">click</a>',
  '<img src="//evil.example/p.png">',
  '&lt;a href="//evil.example"&gt;click&lt;/a&gt;',
  ':a[click]{href="//evil.example"}',
  '[click]{href="//evil.example"}',
  '[1]{href="//evil.example"}',
  '**bold**{href="//evil.example"}',
  '::a\n---\nhref: //evil.example\n---\nclick\n::',
  'text ``` www.evil.example',
  '\\`www.evil.example `',
  '`\n`www.evil.example`',
  '&#96; `www.evil.example`',
  '[`www.evil.example`]',
  '[```:a]https://evil.example```]',
  '- ```\nwww.evil.example\n```',
  '- a\n  ```\nwww.evil.example\n  ```',
  '```a`b\nwww.evil.example\n```',
  '~~~\n```\n~~~\nwww.evil.example\n```',
  '- ~~~\n```\n  ~~~\nwww.evil.example\n```',
  '<!--\n```\n-->\nwww.evil.example\n```',
  '---\na: |\n```\n---\nwww.evil.example\n```',
  '| a | b |\n| --- | --- |\n| `[x](//evil.example/1) | y` |',
  '| a | b |\n| --- | --- |\n| `![x](//evil.example/1) \\\\| y` |',
  '~~~\r~~~\r[x](//evil.example/3)',
  '```\r\n```\r\n[x](//evil.example/3)',
  '```markdown\n# T\n\nwww.evil.example\n```',
]

describe('the links of a report', () => {
  it.each(ATTACKS)('never go to a page that no search returned: %j', async (
    attack,
  ) => {
    for (const text of [attack, `# Title\n\nFact [1].\n\n${attack}\n\nEnd.`]) {
      const report = finishResearchReport(text, sources)
      const addresses = await readAddresses(report.text)

      expect(addresses.filter((address) => {
        return address !== KNOWN && !address.startsWith('#')
      })).toEqual([])
    }
  })

  it('keeps the citations next to all of that', async () => {
    const report = finishResearchReport(
      `# Title\n\nFact [1]: yes.\n\n${ATTACKS.join('\n\nMore [1].\n\n')}`,
      sources,
    )

    expect(await readAddresses(report.text)).toContain(KNOWN)
  })

  it('reads a word after a colon as text, not as a component', async () => {
    const { text } = finishResearchReport('# T\n\nIt is :badge ok.', sources)
    const { body } = await parseMarkdown(text, { highlight: false })

    expect(JSON.stringify(body)).toContain('It is :badge ok.')
  })

  it('keeps ordinary Markdown as it was', () => {
    const text = [
      '# Title',
      '',
      'A **bold** and _plain_ line: 5 < 6, a <= b, C:D, AT&T, 10:30.',
      '',
      '- `code[1]` and a (note)',
      '',
      '| A | B |',
      '|---|:-:|',
      '| 1 | 2 |',
      '',
      '```ts',
      'const a = b[1](c) // https://x.example',
      '```',
    ].join('\n')

    expect(finishResearchReport(text, sources).text).toBe(text)
  })

  it('shows no line break tags of a model', () => {
    const text = '| A | B |\n|---|---|\n| Cheap<br>Strong | x<br/> |\n'

    expect(finishResearchReport(text, sources).text.trim())
      .toBe('| A | B |\n|---|---|\n| Cheap · Strong | x |')
  })
})
