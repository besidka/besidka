import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const MIGRATIONS_PATH = join(process.cwd(), '.drizzle/migrations')

function readMigration(name: string): string[] {
  const folder = readdirSync(MIGRATIONS_PATH)
    .find(folderName => folderName.endsWith(`_${name}`))

  return readFileSync(
    join(MIGRATIONS_PATH, folder ?? '', 'migration.sql'),
    'utf-8',
  ).split('--> statement-breakpoint').map(statement => statement.trim())
}

describe('color theme migrations', () => {
  it('only adds one nullable column to user_settings', () => {
    expect(readMigration('color_theme'))
      .toEqual(['ALTER TABLE `user_settings` ADD `color_theme` text;'])
  })

  it('only adds nullable columns for the colors of an organization', () => {
    expect(readMigration('organization_theme')).toEqual([
      'ALTER TABLE `organizations` ADD `color_theme` text;',
      'ALTER TABLE `organizations` ADD `member_colors_off` integer;',
      'ALTER TABLE `organization_policy_events` ADD `color_theme` text;',
    ])
  })

  it('only adds one nullable column for the mode of an organization', () => {
    expect(readMigration('organization_color_mode'))
      .toEqual(['ALTER TABLE `organizations` ADD `color_mode` text;'])
  })
})
