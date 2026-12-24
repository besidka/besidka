import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const FOLDER = resolve(process.cwd(), 'app/components/Chat/Reasoning')

const rows = readdirSync(FOLDER)
  .filter(name => name.endsWith('.vue'))
  .flatMap((name) => {
    const source = readFileSync(resolve(FOLDER, name), 'utf8')

    return [...source.matchAll(/<summary\b(?:"[^"]*"|[^">])*>/g)]
      .map(match => ({ name, tag: match[0] }))
  })

describe('Chat/Reasoning summary rows', () => {
  it('finds the rows of every step type that has them', () => {
    expect(new Set(rows.map(row => row.name))).toEqual(new Set([
      'ApprovalStep.vue',
      'CodeStep.vue',
      'ConnectorStep.vue',
      'Step.vue',
    ]))
  })

  it.each(rows)('is 48px tall on touch: $name', ({ tag }) => {
    expect(tag).toContain('pointer-coarse:min-h-12')
  })
})
