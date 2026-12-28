import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const MIGRATIONS_PATH = join(process.cwd(), '.drizzle/migrations')

describe('color_theme migration', () => {
  it('only adds one nullable column to user_settings', () => {
    const folder = readdirSync(MIGRATIONS_PATH)
      .find(name => name.endsWith('_color_theme'))
    const sql = readFileSync(
      join(MIGRATIONS_PATH, folder ?? '', 'migration.sql'),
      'utf-8',
    ).trim()

    expect(sql).toBe('ALTER TABLE `user_settings` ADD `color_theme` text;')
  })
})
