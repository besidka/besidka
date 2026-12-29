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

it('only adds tables, indexes and nullable columns', () => {
  const statements = readStatements('_site_offers')

  expect(statements).toHaveLength(6)

  for (const statement of statements) {
    expect(statement).toMatch(
      /^(?:CREATE TABLE `site_offer(?:s|_items)` \(|CREATE (?:UNIQUE )?INDEX |ALTER TABLE `\w+` ADD `\w+` (?:text|integer);$)/,
    )
    expect(statement).not.toMatch(/REFERENCES|DROP|__new_/i)
  }
})
