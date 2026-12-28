import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const MIGRATIONS_PATH = join(process.cwd(), '.drizzle/migrations')

it('only adds five tables, their indexes and one column', () => {
  const files = readdirSync(MIGRATIONS_PATH, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map((entry) => {
      return readFileSync(
        join(MIGRATIONS_PATH, entry.name, 'migration.sql'),
        'utf-8',
      )
    })
    .filter(sql => sql.includes('CREATE TABLE `organization_connectors`'))

  expect(files).toHaveLength(1)

  const statements = files[0]!
    .split('--> statement-breakpoint')
    .map(statement => statement.trim())
  const others = statements.filter((statement) => {
    return !/^CREATE (TABLE|INDEX|UNIQUE INDEX) /.test(statement)
  })

  expect(others).toEqual([
    'ALTER TABLE `organizations` ADD `connector_rule` text;',
  ])
  expect(statements.filter(statement => /^CREATE TABLE /.test(statement)))
    .toHaveLength(5)
  expect(files[0]).toMatch(
    /UNIQUE INDEX .* ON `organization_connectors` \(`organization_id`,`address_hash`\)/,
  )
})
