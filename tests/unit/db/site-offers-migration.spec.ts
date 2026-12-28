import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const MIGRATIONS_PATH = join(process.cwd(), '.drizzle/migrations')

it('only adds tables, indexes and nullable columns', () => {
  const folder = readdirSync(MIGRATIONS_PATH).find((name) => {
    return name.endsWith('_site_offers')
  })!
  const statements = readFileSync(
    join(MIGRATIONS_PATH, folder, 'migration.sql'),
    'utf-8',
  )
    .split('--> statement-breakpoint')
    .map(statement => statement.trim())

  expect(statements).toHaveLength(6)

  for (const statement of statements) {
    expect(statement).toMatch(
      /^(?:CREATE TABLE `site_offer(?:s|_items)` \(|CREATE (?:UNIQUE )?INDEX |ALTER TABLE `\w+` ADD `\w+` (?:text|integer);$)/,
    )
    expect(statement).not.toMatch(/REFERENCES|DROP|__new_/i)
  }
})
