import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getTableConfig } from 'drizzle-orm/sqlite-core'
import { describe, expect, it } from 'vitest'
import {
  organizationInvitations,
  organizationMembers,
  organizations,
} from '~~/server/db/schemas/organizations'

const MIGRATION_PATH = join(
  process.cwd(),
  '.drizzle/migrations/20261226205127_faulty_black_bird/migration.sql',
)

const TRIGGERS_PATH = join(
  process.cwd(),
  '.drizzle/migrations/20261226213108_organization_last_owner/migration.sql',
)

describe('organizations migration', () => {
  it('creates three tables and adds one nullable column to sessions', () => {
    const statements = readFileSync(MIGRATION_PATH, 'utf-8')
      .split('--> statement-breakpoint')
      .map(statement => statement.trim().split(' (')[0]?.trim())
      .filter(statement => !statement?.startsWith('CREATE INDEX')
        && !statement?.startsWith('CREATE UNIQUE INDEX'))

    expect(statements).toEqual([
      'CREATE TABLE `organization_invitations`',
      'CREATE TABLE `organization_members`',
      'CREATE TABLE `organizations`',
      'ALTER TABLE `sessions` ADD `active_organization_id` text;',
    ])
  })

  it('has no foreign key, no row change and no table rebuild', () => {
    const sql = readFileSync(MIGRATION_PATH, 'utf-8')

    expect(sql).not.toMatch(
      /DROP TABLE|__new_|INSERT|UPDATE |DELETE|REFERENCES|PRAGMA/,
    )

    for (const table of [
      organizations, organizationMembers, organizationInvitations,
    ]) {
      expect(getTableConfig(table).foreignKeys).toEqual([])
    }
  })

  it('adds two triggers that keep the last owner and change no row', () => {
    const statements = readFileSync(TRIGGERS_PATH, 'utf-8')
      .split('--> statement-breakpoint')
      .map(statement => statement.trim())

    expect(statements).toHaveLength(2)

    for (const statement of statements) {
      expect(statement).toMatch(
        /^CREATE TRIGGER `trg_organization_members_last_owner_(role|delete)` /,
      )
      expect(statement).toMatch(
        /BEGIN\n\tSELECT RAISE\(ABORT, 'organization_last_owner'\);\nEND;$/,
      )
    }
  })
})
