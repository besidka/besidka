import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getTableConfig } from 'drizzle-orm/sqlite-core'
import { describe, expect, it } from 'vitest'
import * as schema from '~~/server/db/schema'

const MIGRATION_PATH = join(
  process.cwd(),
  '.drizzle/migrations/20261227005100_superb_caretaker/migration.sql',
)

const SPACE_TABLES = [
  'projects', 'chats', 'files', 'research_jobs', 'artifacts', 'documents',
  'voice_calls',
]

describe('spaces migration', () => {
  const statements = readFileSync(MIGRATION_PATH, 'utf-8')
    .split('--> statement-breakpoint')
    .map(statement => statement.trim())

  it('adds one nullable column without a default to every table', () => {
    expect(statements.filter(statement => statement.startsWith('ALTER')))
      .toEqual(SPACE_TABLES.map((table) => {
        return `ALTER TABLE \`${table}\` ADD \`organization_id\` integer;`
      }))
  })

  it('does nothing else than small indexes', () => {
    const others = statements.filter((statement) => {
      return !statement.startsWith('ALTER TABLE')
    })

    expect(others).toHaveLength(6)

    for (const statement of others) {
      expect(statement).toMatch(
        /^CREATE INDEX .* WHERE organization_id IS NOT NULL;$/,
      )
    }
  })

  it('has no foreign key, so no rebuild can delete rows', () => {
    for (const table of [
      schema.projects, schema.chats, schema.files, schema.researchJobs,
      schema.artifacts, schema.documents, schema.voiceCalls,
    ]) {
      const { columns, foreignKeys } = getTableConfig(table)
      const column = columns.find(({ name }) => name === 'organization_id')

      expect(column?.notNull).toBe(false)
      expect(column?.hasDefault).toBe(false)
      expect(foreignKeys.flatMap((key) => {
        return key.reference().columns.map(({ name }) => name)
      })).not.toContain('organization_id')
    }
  })
})
