import type {
  ColorThemeChoice,
  ForcedColorMode,
  SpaceColors,
} from '#shared/utils/color-themes'
import type {
  OrganizationAppearanceEventItem,
} from '#shared/types/organization-appearance.d'
import type {
  OrganizationAppearanceAction,
} from '#shared/utils/organization-features'
import type { OrganizationPolicyChange } from '~~/server/utils/organizations/policy-store'
import type { OrganizationMembership } from '~~/server/utils/organizations/queries'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import {
  DEFAULT_COLOR_THEME_CHOICE,
  FORCED_COLOR_MODES,
  parseColorThemeChoice,
} from '#shared/utils/color-themes'
import {
  ORGANIZATION_APPEARANCE_ACTIONS,
  ORGANIZATION_POLICY_EVENTS_LIMIT,
} from '#shared/utils/organization-features'
import * as schema from '~~/server/db/schema'
import { recordOrganizationEvent } from '~~/server/utils/organizations/policy-store'

/**
 * The colors of an organization (BES-839) and its light or dark mode (BES-840).
 * They only shape the page, so nothing on the server checks them. See
 * `docs/color-themes.md`, section 5.4.
 */

type DbClient = ReturnType<typeof useDb>

const { organizationPolicyEvents, organizations } = schema

/** Null while the person does not have the color themes. */
export function readOrganizationColors(
  organization: Pick<
    OrganizationMembership,
    'colorTheme' | 'memberColorsOff' | 'colorMode'
  > | null,
): SpaceColors {
  return {
    colorTheme: parseColorThemeChoice(organization?.colorTheme)
      ?? DEFAULT_COLOR_THEME_CHOICE,
    areMemberColorsAllowed: organization?.memberColorsOff !== true,
    colorMode: FORCED_COLOR_MODES.find((mode) => {
      return mode === organization?.colorMode
    }) ?? null,
  }
}

export async function setOrganizationColorTheme(
  db: DbClient,
  change: OrganizationPolicyChange,
  { accent, neutral }: ColorThemeChoice,
): Promise<void> {
  const colorTheme = { accent, neutral }
  const nextTheme = JSON.stringify(colorTheme)
  const savedTheme = sql`coalesce(
    ${organizations.colorTheme},
    ${JSON.stringify(DEFAULT_COLOR_THEME_CHOICE)}
  )`

  await db.batch([
    recordOrganizationEvent(
      db,
      change,
      { action: 'color-theme-set', colorTheme },
      sql`${savedTheme} <> ${nextTheme}`,
    ),
    db
      .update(organizations)
      .set({ colorTheme: sql`${nextTheme}` })
      .where(eq(organizations.id, change.organizationId)),
  ])
}

export async function setOrganizationMemberColors(
  db: DbClient,
  change: OrganizationPolicyChange,
  areMemberColorsAllowed: boolean,
): Promise<void> {
  const memberColorsOff = areMemberColorsAllowed ? null : true

  await db.batch([
    recordOrganizationEvent(
      db,
      change,
      {
        action: areMemberColorsAllowed
          ? 'member-colors-on'
          : 'member-colors-off',
      },
      sql`coalesce(${organizations.memberColorsOff}, 0)
        <> ${areMemberColorsAllowed ? 0 : 1}`,
    ),
    db
      .update(organizations)
      .set({ memberColorsOff })
      .where(eq(organizations.id, change.organizationId)),
  ])
}

/** Null gives light and dark back to the members. */
export async function setOrganizationColorMode(
  db: DbClient,
  change: OrganizationPolicyChange,
  colorMode: ForcedColorMode | null,
): Promise<void> {
  await db.batch([
    recordOrganizationEvent(
      db,
      change,
      { action: `color-mode-${colorMode ?? 'both'}` },
      sql`${organizations.colorMode} IS NOT ${colorMode}`,
    ),
    db
      .update(organizations)
      .set({ colorMode })
      .where(eq(organizations.id, change.organizationId)),
  ])
}

export async function listOrganizationAppearanceEvents(
  db: DbClient,
  organizationId: number,
): Promise<OrganizationAppearanceEventItem[]> {
  const rows = await db
    .select({
      id: organizationPolicyEvents.id,
      action: organizationPolicyEvents.action,
      colorTheme: organizationPolicyEvents.colorTheme,
      createdAt: organizationPolicyEvents.createdAt,
      actorName: schema.users.name,
    })
    .from(organizationPolicyEvents)
    .leftJoin(
      schema.users,
      eq(schema.users.id, organizationPolicyEvents.actorUserId),
    )
    .where(and(
      eq(organizationPolicyEvents.organizationId, organizationId),
      inArray(organizationPolicyEvents.action, [
        ...ORGANIZATION_APPEARANCE_ACTIONS,
      ]),
    ))
    .orderBy(desc(organizationPolicyEvents.id))
    .limit(ORGANIZATION_POLICY_EVENTS_LIMIT)

  return rows.map((row) => {
    return {
      ...row,
      id: String(row.id),
      action: row.action as OrganizationAppearanceAction,
      colorTheme: parseColorThemeChoice(row.colorTheme),
      createdAt: row.createdAt.toISOString(),
    }
  })
}
