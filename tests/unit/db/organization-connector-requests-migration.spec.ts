import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const MIGRATIONS_PATH = join(process.cwd(), '.drizzle/migrations')
const TABLE = 'organization_connector_requests'

it('only adds the table of the requests and two columns that can be null',
  () => {
    const files = readdirSync(MIGRATIONS_PATH, { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map((entry) => {
        return readFileSync(
          join(MIGRATIONS_PATH, entry.name, 'migration.sql'),
          'utf-8',
        )
      })
      .filter(sql => sql.includes(`CREATE TABLE \`${TABLE}\``))

    expect(files).toHaveLength(1)

    const statements = files[0]!
      .split('--> statement-breakpoint')
      .map(statement => statement.trim())
    const others = statements.filter((statement) => {
      return !/^CREATE (?:UNIQUE INDEX|INDEX|TABLE) /.test(statement)
    })

    expect(others.toSorted()).toEqual([
      'ALTER TABLE `organizations` ADD `connector_requests_emailed_at` '
      + 'integer;',
      'ALTER TABLE `organizations` ADD `connector_requests_off` integer;',
    ])
    expect(statements).toHaveLength(7)
    expect(files[0]).toMatch(new RegExp(
      `UNIQUE INDEX .* ON \`${TABLE}\` `
      + '\\(`organization_id`,`user_id`,`address_hash`\\)',
    ))
    expect(files[0]).not.toContain('REFERENCES')
  })

it('adds the mark of a directory address as a column that can be null', () => {
  const statements = readdirSync(MIGRATIONS_PATH, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map((entry) => {
      return readFileSync(
        join(MIGRATIONS_PATH, entry.name, 'migration.sql'),
        'utf-8',
      ).trim()
    })
    .filter(sql => sql.includes('`is_from_directory`'))

  expect(statements)
    .toEqual([`ALTER TABLE \`${TABLE}\` ADD \`is_from_directory\` integer;`])
})
