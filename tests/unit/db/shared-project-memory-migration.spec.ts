import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const MIGRATION_PATH = join(
  process.cwd(),
  '.drizzle/migrations/20261228074917_shared_project_memory/migration.sql',
)

it('only adds a table, columns and indexes', () => {
  const statements = readFileSync(MIGRATION_PATH, 'utf-8')
    .split('--> statement-breakpoint')
    .map(statement => statement.trim())
  const others = statements.filter((statement) => {
    return !/^(ALTER TABLE `\w+` ADD |CREATE (UNIQUE )?INDEX )/.test(statement)
  })

  expect(others).toEqual([
    expect.stringMatching(/^CREATE TABLE `project_memory_entries` \(/),
    'DROP INDEX `uq_memory_entries_account_slug`;',
  ])
  expect(statements.at(-1)).toBe('CREATE UNIQUE INDEX '
    + '`uq_memory_entries_account_slug` ON `memory_entries` '
    + '(`user_id`,`category`,`slug`) WHERE project_id is null and '
    + 'organization_id is null;')
  expect(statements.filter(statement => statement.includes('NOT NULL'))
    .filter(statement => statement.startsWith('ALTER')))
    .toEqual([expect.stringContaining('DEFAULT \'idle\' NOT NULL')])
})
