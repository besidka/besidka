import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { parseMarkdown } from '@nuxtjs/mdc/runtime'
import { describe, expect, it } from 'vitest'

const HELP_DIRECTORY = join(process.cwd(), 'content/help')

const EXPECTED_SECTIONS = [
  'artifacts',
  'documents',
  'run-code',
  'voice-chat',
  'connectors',
  'google',
  'google-data',
  'skills',
  'context-panel',
  'labs',
]

const CLOSED_FEATURE_PATTERNS: Array<[string, RegExp]> = [
  ['public artifact links', /public (artifact )?links?|share an artifact/i],
  ['artifact saved progress', /saved progress|viewer storage/i],
  ['artifact model bridge', /llm bridge|artifacts? that (call|ask) a model/i],
  ['skill scripts', /skill scripts?/i],
  ['deep research', /deep research/i],
  ['saving to Google Drive', /save (it |files? )?to (google )?drive/i],
  ['Drive writes', /create (a )?(drive )?folder|\brenam(e|es|ing)\b.*\bdrive|\bmov(e|es|ing)\b.*\bdrive/i],
  ['Besidka tools', /besidka tools/i],
  ['built-in connectors', /built-in connectors?/i],
  ['British spelling', /\b(colour|behaviour|licence|organis|centre)/i],
  ['the word markup', /\bmarkup\b/i],
]

const SITE_LINK_PATTERN = /\]\(((?:\/|#)[^)\s]*)\)/g

function readHelpFile(name: string): string {
  return readFileSync(join(HELP_DIRECTORY, `${name}.md`), 'utf-8')
}

async function parseHelpFile(name: string) {
  return parseMarkdown(readHelpFile(name), { highlight: false })
}

function headingIdsOf(path: string): string[] {
  const source = readFileSync(join(process.cwd(), path), 'utf-8')

  return [...source.matchAll(/^#{1,6}\s+(.+)$/gm)].map((match) => {
    return (match[1] ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-')
  })
}

describe('content/help', () => {
  it('has exactly one file per planned help section', () => {
    const names = readdirSync(HELP_DIRECTORY)
      .filter(fileName => fileName.endsWith('.md'))
      .map(fileName => fileName.replace(/\.md$/, ''))

    expect([...names].sort()).toEqual([...EXPECTED_SECTIONS].sort())
  })

  it('gives every section a unique order, a title and a description',
    async () => {
      const orders = new Set<number>()

      for (const name of EXPECTED_SECTIONS) {
        const { data } = await parseHelpFile(name)

        expect(typeof data.title, `${name} title`).toBe('string')
        expect(typeof data.description, `${name} description`).toBe('string')
        expect(
          (data.description as string).length,
          `${name} description length`,
        ).toBeLessThanOrEqual(140)
        expect(typeof data.order, `${name} order`).toBe('number')
        expect(typeof data.updatedAt, `${name} updatedAt`).toBe('string')
        orders.add(data.order as number)
      }

      expect(orders.size).toBe(EXPECTED_SECTIONS.length)
    })

  it('uses no Markdown headings, so anchors cannot clash across sections',
    () => {
      for (const name of EXPECTED_SECTIONS) {
        const body = readHelpFile(name).replace(/^---[\s\S]*?---/, '')

        expect(body, `${name} body`).not.toMatch(/^#{1,6}\s/m)
      }
    })

  it.each(CLOSED_FEATURE_PATTERNS)(
    'does not mention %s',
    (_label, pattern) => {
      for (const name of EXPECTED_SECTIONS) {
        expect(readHelpFile(name), `${name}`).not.toMatch(pattern)
      }
    },
  )

  it('links only to site pages and anchors that exist', () => {
    const legalHeadings = new Map<string, string[]>([
      ['/privacy-policy', headingIdsOf('content/legal/privacy-policy.md')],
      ['/terms-of-use', headingIdsOf('content/legal/terms-of-use.md')],
      ['/cookie-policy', headingIdsOf('content/legal/cookie-policy.md')],
    ])

    for (const name of EXPECTED_SECTIONS) {
      for (const match of readHelpFile(name).matchAll(SITE_LINK_PATTERN)) {
        const [path = '', anchor] = (match[1] ?? '').split('#')

        if (path === '') {
          expect(EXPECTED_SECTIONS, `${name} links ${match[1]}`)
            .toContain(anchor)

          continue
        }

        if (legalHeadings.has(path)) {
          if (anchor) {
            expect(
              legalHeadings.get(path),
              `${name} links ${match[1]}`,
            ).toContain(anchor)
          }

          continue
        }

        if (path === '/help') {
          expect(EXPECTED_SECTIONS, `${name} links ${match[1]}`)
            .toContain(anchor)

          continue
        }

        const knownPage = ['/byok', '/memory'].includes(path)
          || existsSync(join(
            process.cwd(),
            'content/key-guides',
            `${path.replace('/guides/', '')}.md`,
          ))

        expect(knownPage, `${name} links ${match[1]}`).toBe(true)
      }
    }
  })
})
