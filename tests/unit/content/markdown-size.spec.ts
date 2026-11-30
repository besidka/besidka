import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const MAX_FILE_BYTES = 1_000_000
const MIN_REPEATED_LINE_LENGTH = 40
const MAX_LINE_REPEATS = 100
const SCANNED_DIRECTORIES = ['docs', 'content']

function listMarkdownFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name)

    if (statSync(path).isDirectory()) {
      return listMarkdownFiles(path)
    }

    return path.endsWith('.md') ? [path] : []
  })
}

function countMostRepeatedLine(text: string): number {
  const counts = new Map<string, number>()

  for (const line of text.split('\n')) {
    if (line.length >= MIN_REPEATED_LINE_LENGTH) {
      counts.set(line, (counts.get(line) ?? 0) + 1)
    }
  }

  return Math.max(0, ...counts.values())
}

describe('markdown files', () => {
  const files = SCANNED_DIRECTORIES.flatMap((directory) => {
    return listMarkdownFiles(join(process.cwd(), directory))
  })

  it('finds the docs and content files', () => {
    expect(files.length).toBeGreaterThan(50)
  })

  it.each(files)('%s is not a runaway edit', (file) => {
    expect(statSync(file).size).toBeLessThan(MAX_FILE_BYTES)
    expect(
      countMostRepeatedLine(readFileSync(file, 'utf-8')),
    ).toBeLessThanOrEqual(MAX_LINE_REPEATS)
  })
})
