import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { COLOR_THEMES } from '#shared/utils/color-themes'
import {
  countColorThemes,
} from '~~/server/utils/analytics/color-theme-stats'

const SKY = '{"accent":"sky","neutral":"gray"}'
const OCEAN = '{"accent":"blue","neutral":"slate"}'
const TEAL_ZINC = '{"accent":"teal","neutral":"zinc"}'

describe('countColorThemes', () => {
  let sqlite: InstanceType<typeof Database>

  function count() {
    return countColorThemes(drizzle({ client: sqlite }) as never)
  }

  function seed(input: {
    users: number
    userThemes?: (string | null)[]
    organizationThemes?: (string | null)[]
  }) {
    const addUser = sqlite.prepare('INSERT INTO users DEFAULT VALUES')
    const addSettings = sqlite.prepare(
      'INSERT INTO user_settings (color_theme) VALUES (?)',
    )
    const addOrganization = sqlite.prepare(
      'INSERT INTO organizations (color_theme) VALUES (?)',
    )

    for (let index = 0; index < input.users; index++) {
      addUser.run()
    }

    input.userThemes?.forEach(theme => addSettings.run(theme))
    input.organizationThemes?.forEach(theme => addOrganization.run(theme))
  }

  beforeEach(() => {
    sqlite = new Database(':memory:')
    sqlite.exec(`
      CREATE TABLE users (id integer PRIMARY KEY);
      CREATE TABLE user_settings (id integer PRIMARY KEY, color_theme text);
      CREATE TABLE organizations (id integer PRIMARY KEY, color_theme text);
    `)
  })

  afterEach(() => {
    sqlite.close()
  })

  it('lists every ready-made theme with zero when nobody picked one', async () => {
    seed({ users: 3, userThemes: [null] })

    const result = await count()

    expect(result.themes).toHaveLength(COLOR_THEMES.length)
    expect(result.themes.every((row) => {
      return row.kind === 'ready' && row.users === 0 && row.organizations === 0
    })).toBe(true)
    expect(result.usersWithoutTheme).toBe(3)
    expect(result.organizationsWithoutTheme).toBe(0)
  })

  it('counts people and organizations, the most used theme first', async () => {
    seed({
      users: 10,
      userThemes: [OCEAN, SKY, SKY, TEAL_ZINC, null],
      organizationThemes: [OCEAN, null],
    })

    const result = await count()

    expect(result.themes.slice(0, 3)).toEqual([
      { theme: 'Sky', kind: 'ready', users: 2, organizations: 0 },
      { theme: 'Ocean', kind: 'ready', users: 1, organizations: 1 },
      { theme: 'Teal, Zinc', kind: 'own', users: 1, organizations: 0 },
    ])
    expect(result.usersWithoutTheme).toBe(6)
    expect(result.organizationsWithoutTheme).toBe(1)
  })

  it('adds up the same pair saved in another key order', async () => {
    seed({
      users: 2,
      userThemes: [SKY, '{"neutral":"gray","accent":"sky"}'],
    })

    const result = await count()

    expect(result.themes[0]).toMatchObject({ theme: 'Sky', users: 2 })
  })

  it('counts an unknown color as no theme', async () => {
    seed({ users: 1, userThemes: ['{"accent":"crimson","neutral":"gray"}'] })

    const result = await count()

    expect(result.themes).toHaveLength(COLOR_THEMES.length)
    expect(result.usersWithoutTheme).toBe(1)
  })
})
