import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const MIGRATIONS_PATH = join(process.cwd(), '.drizzle/migrations')

it('only adds one table and its indexes', () => {
  const files = readdirSync(MIGRATIONS_PATH, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map((entry) => {
      return readFileSync(
        join(MIGRATIONS_PATH, entry.name, 'migration.sql'),
        'utf-8',
      )
    })
    .filter(sql => sql.includes('CREATE TABLE `sso_providers`'))

  expect(files).toHaveLength(1)

  const statements = files[0]!
    .split('--> statement-breakpoint')
    .map(statement => statement.trim())

  expect(statements).toHaveLength(3)

  for (const statement of statements) {
    expect(statement).toMatch(/^CREATE (TABLE|UNIQUE INDEX) /)
  }

  expect(files[0]).toMatch(
    /UNIQUE INDEX .* ON `sso_providers` \(`organization_id`\)/,
  )
})
