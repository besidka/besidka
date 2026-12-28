import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = process.cwd()
const ROUTES = 'server/api/v1/projects/[id]/shared-memory'
const WRITER = 'server/utils/projects/shared-memory'

/** Sets the author to nobody when an account is deleted. */
const ANONYMIZER = 'server/utils/projects/ownerless.ts'

function listSources(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name)

    if (statSync(path).isDirectory()) {
      return name === 'node_modules' ? [] : listSources(path)
    }

    return /\.(?:ts|mjs)$/.test(name) ? [path] : []
  })
}

const sources = ['server', 'workers', 'packages', 'shared']
  .flatMap(directory => listSources(join(ROOT, directory)))
  .map((path): [string, string] => {
    return [relative(ROOT, path), readFileSync(path, 'utf8')]
  })

function pathsWith(pattern: RegExp): string[] {
  return sources
    .filter(([, source]) => pattern.test(source))
    .map(([path]) => path)
    .sort()
}

describe('writers of the shared memory of a project', () => {
  it('lets only the routes import the module that writes', () => {
    expect(pathsWith(/['"][^'"]*projects\/shared-memory(?:\.ts)?['"]/))
      .toEqual([
        `${ROUTES}/[entryId].delete.ts`,
        `${ROUTES}/[entryId].patch.ts`,
        `${ROUTES}/index.get.ts`,
        `${ROUTES}/index.post.ts`,
        `${WRITER}-request.ts`,
      ])
    expect(pathsWith(/(?:add|update)SharedMemoryEntr(?:y|ies)\b/)).toEqual([
      `${ROUTES}/[entryId].patch.ts`,
      `${ROUTES}/index.post.ts`,
      `${WRITER}.ts`,
    ])
  })

  it('writes the table in one place', () => {
    const table = String.raw`(?:project_memory_entries|\$\{(?:schema\.)?`
      + String.raw`projectMemoryEntries\})`

    expect(pathsWith(new RegExp([
      String.raw`insert\(\s*(?:schema\.)?projectMemoryEntries\b`,
      String.raw`insert\s+(?:or\s+\w+\s+)?into\s+${table}`,
    ].join('|'), 'i'))).toEqual([`${WRITER}.ts`])
    expect(pathsWith(new RegExp([
      String.raw`update\(\s*(?:schema\.)?projectMemoryEntries\b`,
      String.raw`\bupdate\s+${table}`,
    ].join('|'), 'i'))).toEqual([ANONYMIZER, `${WRITER}.ts`])
  })

  it('changes no text when an account is deleted', () => {
    const source = sources.find(([path]) => path === ANONYMIZER)![1]
    const updates = source.match(
      /update\(projectMemoryEntries\)\s*\.set\([^)]*\)/g,
    )!.map(update => update.replace(/\s+/g, ''))

    expect(updates).toEqual([
      'update(projectMemoryEntries).set({addedBy:0})',
      'update(projectMemoryEntries).set({updatedBy:0})',
    ])
  })

  it('offers no route by another way', () => {
    expect(sources.map(([path]) => path).filter((path) => {
      return path.startsWith('server/api') && path.includes('shared-memory')
    }).sort()).toEqual([
      `${ROUTES}/[entryId].delete.ts`,
      `${ROUTES}/[entryId].patch.ts`,
      `${ROUTES}/index.get.ts`,
      `${ROUTES}/index.post.ts`,
    ])
  })
})
