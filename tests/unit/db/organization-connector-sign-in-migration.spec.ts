import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const MIGRATIONS_PATH = join(process.cwd(), '.drizzle/migrations')

it('only adds three columns that can be null and three indexes', () => {
  const files = readdirSync(MIGRATIONS_PATH, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map((entry) => {
      return readFileSync(
        join(MIGRATIONS_PATH, entry.name, 'migration.sql'),
        'utf-8',
      )
    })
    .filter((sql) => {
      return sql.includes('ALTER TABLE `connectors` ADD `organization_id`')
    })

  expect(files).toHaveLength(1)

  const statements = files[0]!
    .split('--> statement-breakpoint')
    .map(statement => statement.trim())
  const others = statements.filter((statement) => {
    return !/^CREATE (?:UNIQUE )?INDEX /.test(statement)
  })

  expect(others.toSorted()).toEqual([
    'ALTER TABLE `connector_tool_calls` ADD `organization_connector_id` '
    + 'integer;',
    'ALTER TABLE `connectors` ADD `organization_connector_id` integer;',
    'ALTER TABLE `connectors` ADD `organization_id` integer;',
  ])
  expect(statements).toHaveLength(6)
  expect(files[0]).toMatch(
    /UNIQUE INDEX .* ON `connectors` \(`user_id`,`organization_connector_id`\)/,
  )
})
