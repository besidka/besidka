import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { matchesGlob } from 'node:path'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'

const RULES_DIRECTORY = '.claude/rules'
const MAX_AGENTS_LINES = 200

const instructions = readFileSync('AGENTS.md', 'utf8')
const ruleFiles = readdirSync(RULES_DIRECTORY)
const trackedFiles = execFileSync('git', ['ls-files'], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
}).split('\n')

describe('AGENTS.md', () => {
  it('stays short: details belong in a rule file or in docs/', () => {
    expect(instructions.split('\n').length)
      .toBeLessThanOrEqual(MAX_AGENTS_LINES)
  })

  it('lists every rule file and names none that is missing', () => {
    const listed = [...instructions.matchAll(/\.claude\/rules\/([\w-]+\.md)/g)]
      .map(match => match[1])

    expect([...new Set(listed)].sort()).toEqual([...ruleFiles].sort())
  })
})

describe.each(ruleFiles)('%s', (fileName) => {
  const content = readFileSync(`${RULES_DIRECTORY}/${fileName}`, 'utf8')
  const frontmatter = content.match(/^---\n([\s\S]+?)\n---\n/)?.[1] ?? ''
  const paths: string[] = parse(frontmatter)?.paths ?? []

  it('loads only for the files it covers', () => {
    expect(paths.length).toBeGreaterThan(0)
  })

  it('has no pattern without a matching file', () => {
    const unused = paths.filter((pattern) => {
      return !trackedFiles.some(file => matchesGlob(file, pattern))
    })

    expect(unused).toEqual([])
  })
})
