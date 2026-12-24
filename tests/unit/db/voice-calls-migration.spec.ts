import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getTableConfig } from 'drizzle-orm/sqlite-core'
import { voiceCalls } from '~~/server/db/schemas/voice-calls'

const MIGRATION_PATH = join(
  process.cwd(),
  '.drizzle/migrations/20261224231944_slow_whiplash/migration.sql',
)

describe('voice calls migration', () => {
  it('creates one table and adds two nullable columns', () => {
    const statements = readFileSync(MIGRATION_PATH, 'utf-8')
      .split('--> statement-breakpoint')
      .map(statement => statement.trim())
      .filter(Boolean)
      .map(statement => statement.split('(')[0]?.trim())

    expect(statements).toEqual([
      'CREATE TABLE `voice_calls`',
      'ALTER TABLE `user_settings` ADD `voice_chat` text;',
      'ALTER TABLE `messages` ADD `voice_call_id` integer;',
      'CREATE UNIQUE INDEX `uq_voice_calls_open_user` ON `voice_calls`',
      'CREATE INDEX `idx_voice_calls_user_started` ON `voice_calls`',
      'CREATE INDEX `idx_voice_calls_chat` ON `voice_calls`',
    ])
  })

  it('has no foreign key, no row change and no table rebuild', () => {
    const sql = readFileSync(MIGRATION_PATH, 'utf-8')

    expect(sql).not.toMatch(
      /DROP TABLE|__new_|INSERT|UPDATE |DELETE|REFERENCES|PRAGMA/,
    )
    expect(getTableConfig(voiceCalls).foreignKeys).toEqual([])
  })
})
