import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'

const MIGRATIONS_PATH = join(process.cwd(), '.drizzle/migrations')
const TABLE = 'organization_connector_accounts'

it('only adds the tables of the keys that everybody uses', () => {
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

  expect(statements).toHaveLength(7)
  expect(statements.every((statement) => {
    return /^CREATE (?:UNIQUE INDEX|INDEX|TABLE) /.test(statement)
  })).toBe(true)
  expect(files[0]).toMatch(new RegExp(
    `UNIQUE INDEX .* ON \`${TABLE}\` \\(\`connector_id\`\\)`,
  ))
  expect(files[0]).toMatch(new RegExp(
    'UNIQUE INDEX .* ON `organization_connector_opt_outs` '
    + '\\(`connector_id`,`user_id`\\)',
  ))
  expect(files[0]).not.toContain('REFERENCES')
})
