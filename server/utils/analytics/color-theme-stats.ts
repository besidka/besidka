import type { ColorThemeChoice } from '#shared/utils/color-themes'
import { count, isNotNull } from 'drizzle-orm'
import {
  COLOR_THEMES,
  getColorThemeName,
  parseColorThemeChoice,
} from '#shared/utils/color-themes'
import * as schema from '~~/server/db/schema'

export interface ColorThemeCount {
  theme: string
  /** `own` is a pair of colors that is not a ready-made theme. */
  kind: 'ready' | 'own'
  users: number
  organizations: number
}

export interface ColorThemeStats {
  themes: ColorThemeCount[]
  /** Accounts that never picked a theme, so they see the Besidka one. */
  usersWithoutTheme: number
  organizationsWithoutTheme: number
}

interface ChoiceRow {
  colorTheme: ColorThemeChoice | null
  total: number
}

/**
 * Counts the saved color themes in D1 for the hourly Axiom snapshot
 * (docs/color-themes.md, section 5.8). Every ready-made theme is in the list,
 * also with zero, because the chart must show the themes nobody uses. A pair
 * of own colors is in the list only while somebody uses it. A saved value with
 * an unknown color counts as no theme, as it does in the app.
 */
export async function countColorThemes(
  db: ReturnType<typeof useDb>,
): Promise<ColorThemeStats> {
  const userRows = await db
    .select({ colorTheme: schema.userSettings.colorTheme, total: count() })
    .from(schema.userSettings)
    .where(isNotNull(schema.userSettings.colorTheme))
    .groupBy(schema.userSettings.colorTheme)
  const organizationRows = await db
    .select({ colorTheme: schema.organizations.colorTheme, total: count() })
    .from(schema.organizations)
    .where(isNotNull(schema.organizations.colorTheme))
    .groupBy(schema.organizations.colorTheme)
  const [allUsers] = await db.select({ total: count() }).from(schema.users)
  const [allOrganizations] = await db
    .select({ total: count() })
    .from(schema.organizations)

  const counts = new Map<string, ColorThemeCount>(
    COLOR_THEMES.map(({ name }) => {
      return [name, { theme: name, kind: 'ready', users: 0, organizations: 0 }]
    }),
  )

  function addRows(rows: ChoiceRow[], key: 'users' | 'organizations'): number {
    let picked = 0

    for (const row of rows) {
      const choice = parseColorThemeChoice(row.colorTheme)

      if (!choice) {
        continue
      }

      const theme = getColorThemeName(choice)
      const themeCount = counts.get(theme)
        ?? { theme, kind: 'own', users: 0, organizations: 0 }

      themeCount[key] += row.total
      picked += row.total
      counts.set(theme, themeCount)
    }

    return picked
  }

  const usersWithTheme = addRows(userRows, 'users')
  const organizationsWithTheme = addRows(organizationRows, 'organizations')
  const themes = [...counts.values()].sort((left, right) => {
    return right.users - left.users
      || right.organizations - left.organizations
      || left.theme.localeCompare(right.theme)
  })

  return {
    themes,
    usersWithoutTheme: (allUsers?.total ?? 0) - usersWithTheme,
    organizationsWithoutTheme:
      (allOrganizations?.total ?? 0) - organizationsWithTheme,
  }
}
