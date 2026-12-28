import { createError } from 'evlog'
import { defineEventHandler, readValidatedBody } from 'nuxt/server'
import { z } from 'zod'
import {
  COLOR_THEMES_FEATURE_KEY,
  FORCED_COLOR_MODES,
} from '#shared/utils/color-themes'
import { colorThemeSchema } from '#shared/utils/user-settings-schemas'
import { requireFeature } from '~~/server/utils/features/guards'
import {
  setOrganizationColorMode,
  setOrganizationColorTheme,
  setOrganizationMemberColors,
} from '~~/server/utils/organizations/appearance'
import {
  logOrganizationPolicyChange,
  openOrganizationPolicyChange,
} from '~~/server/utils/organizations/policy-request'

/** One change at a time, so each one has its own line in the record. */
const bodySchema = z.union([
  z.strictObject({ colorTheme: colorThemeSchema }),
  z.strictObject({ areMemberColorsAllowed: z.boolean() }),
  z.strictObject({ colorMode: z.enum(FORCED_COLOR_MODES).nullable() }),
])

/**
 * The colors of the organization, whether members can use their own, and
 * whether it has only light or only dark.
 */
export default defineEventHandler(async (event) => {
  const change = await openOrganizationPolicyChange(event)

  await requireFeature(event, COLOR_THEMES_FEATURE_KEY, null)

  const body = await readValidatedBody(event, bodySchema.safeParse)

  if (body.error) {
    throw createError({
      message: 'Invalid request body',
      status: 400,
      why: body.error.message,
    })
  }

  const db = useDb()

  if ('colorTheme' in body.data) {
    const { colorTheme } = body.data

    await setOrganizationColorTheme(db, change, colorTheme)
    logOrganizationPolicyChange(event, change, 'color-theme-set', colorTheme)

    return { colorTheme }
  }

  if ('colorMode' in body.data) {
    const { colorMode } = body.data

    await setOrganizationColorMode(db, change, colorMode)
    logOrganizationPolicyChange(
      event,
      change,
      `color-mode-${colorMode ?? 'both'}`,
    )

    return { colorMode }
  }

  const { areMemberColorsAllowed } = body.data

  await setOrganizationMemberColors(db, change, areMemberColorsAllowed)
  logOrganizationPolicyChange(
    event,
    change,
    areMemberColorsAllowed ? 'member-colors-on' : 'member-colors-off',
  )

  return { areMemberColorsAllowed }
})
