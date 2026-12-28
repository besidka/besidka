import type { ColorThemeChoice } from '#shared/utils/color-themes'
import type { OrganizationAppearanceAction } from '#shared/utils/organization-features'

export interface OrganizationAppearanceEventItem {
  id: string
  action: OrganizationAppearanceAction
  /** Only for a change of the theme. */
  colorTheme: ColorThemeChoice | null
  /** Null after that person deleted their account. */
  actorName: string | null
  createdAt: string
}

export interface OrganizationAppearanceHistoryPayload {
  events: OrganizationAppearanceEventItem[]
}
