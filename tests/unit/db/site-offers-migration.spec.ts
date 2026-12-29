import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const MIGRATIONS_PATH = join(process.cwd(), '.drizzle/migrations')

function readStatements(suffix: string): string[] {
  const folder = readdirSync(MIGRATIONS_PATH).find((name) => {
    return name.endsWith(suffix)
  })!

  return readFileSync(
    join(MIGRATIONS_PATH, folder, 'migration.sql'),
    'utf-8',
  )
    .split('--> statement-breakpoint')
    .map(statement => statement.trim())
}

it('adds the switches of an offer as one nullable column', () => {
  expect(readStatements('_site_offer_tools'))
    .toEqual(['ALTER TABLE `site_offers` ADD `tools` text;'])
})

it.each([
  ['_site_offers', 6],
  ['_site_offer_limits', 9],
  ['_site_usage_marks', 7],
  ['_free_models_banner', 2],
])('only adds tables, indexes and nullable columns: %s', (suffix, count) => {
  const statements = readStatements(suffix)

  expect(statements).toHaveLength(count)

  for (const statement of statements) {
    expect(statement).toMatch(
      /^(?:CREATE TABLE `site_(?:offers|offer_items|offer_spending|usage_reservations|usage_marks)` \(|CREATE (?:UNIQUE )?INDEX |ALTER TABLE `\w+` ADD `\w+` (?:text|integer|real);$)/,
    )
    expect(statement).not.toMatch(/REFERENCES|DROP|__new_/i)
  }
})
