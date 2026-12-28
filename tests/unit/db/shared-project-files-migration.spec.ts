import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const MIGRATION_PATH = join(
  process.cwd(),
  '.drizzle/migrations/20261228024659_dashing_christian_walker/migration.sql',
)

it('only adds nullable columns and one index', () => {
  const statements = readFileSync(MIGRATION_PATH, 'utf-8')
    .split('--> statement-breakpoint')
    .map(statement => statement.trim())

  expect(statements).toHaveLength(5)

  for (const statement of statements) {
    expect(statement).toMatch(
      /^(ALTER TABLE `\w+` ADD `\w+` (integer|text);|CREATE INDEX .*;)$/,
    )
  }
})
