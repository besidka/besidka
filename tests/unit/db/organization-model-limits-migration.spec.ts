import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const MIGRATIONS_PATH = join(process.cwd(), '.drizzle/migrations')

it('only adds nullable columns', () => {
  const folder = readdirSync(MIGRATIONS_PATH).find((name) => {
    return name.endsWith('_organization_model_limits')
  })!
  const statements = readFileSync(
    join(MIGRATIONS_PATH, folder, 'migration.sql'),
    'utf-8',
  )
    .split('--> statement-breakpoint')
    .map(statement => statement.trim())

  expect(statements).toHaveLength(3)

  for (const statement of statements) {
    expect(statement).toMatch(/^ALTER TABLE `\w+` ADD `\w+` text;$/)
  }
})
