import type { OrganizationDetail } from '#shared/types/organizations.d'
import type { ColorThemeChoice, SpaceColors } from '#shared/utils/color-themes'
import {
  DEFAULT_COLOR_THEME_CHOICE,
  isSameColorTheme,
} from '#shared/utils/color-themes'

/** Every change of the colors adds a line to the history. */
export function getOrganizationAppearanceHistoryKey(slug: string): string {
  return `organization-appearance-history:${slug}`
}

/**
 * The colors of an organization, for the page of its owners and admins
 * (BES-839). They come with the features, so a change shows at once.
 */
export function useOrganizationAppearance(
  organization: () => OrganizationDetail,
) {
  const { features, refreshFeatures } = useFeatures()
  const { run: runThemeChange } = useOrganizationChange()
  const {
    isPending: isMemberColorsPending,
    run: runMemberColorsChange,
  } = useOrganizationChange()

  /** Shown while it is saved. */
  const pickedTheme = shallowRef<ColorThemeChoice | null>(null)
  let isSavingTheme = false

  const savedColors = computed<SpaceColors>(() => {
    return features.value?.spaces.find(({ id }) => id === organization().id)
      ?? {
        colorTheme: DEFAULT_COLOR_THEME_CHOICE,
        areMemberColorsAllowed: true,
      }
  })
  const colorTheme = computed<ColorThemeChoice>(() => {
    return pickedTheme.value ?? savedColors.value.colorTheme
  })
  const areMemberColorsAllowed = computed<boolean>(() => {
    return savedColors.value.areMemberColorsAllowed
  })

  async function save(body: Partial<SpaceColors>): Promise<void> {
    const { slug } = organization()

    await changeOrganization(
      `/api/v1/organizations/${slug}/appearance`,
      'PUT',
      body,
    )
    await Promise.all([
      refreshFeatures(),
      refreshNuxtData(getOrganizationAppearanceHistoryKey(slug)),
    ])
  }

  /**
   * The arrow keys pick one theme after another. One save runs at a time, and
   * a theme that was replaced while it waited is not sent.
   */
  async function pickColorTheme(choice: ColorThemeChoice): Promise<void> {
    pickedTheme.value = choice

    if (isSavingTheme) {
      return
    }

    isSavingTheme = true

    let savedTheme = savedColors.value.colorTheme

    while (!isSameColorTheme(pickedTheme.value, savedTheme)) {
      const nextTheme: ColorThemeChoice = pickedTheme.value
      const isSaved = await runThemeChange(
        () => save({ colorTheme: nextTheme }),
        'The color theme was not saved',
      )

      if (!isSaved) {
        break
      }

      savedTheme = nextTheme
    }

    isSavingTheme = false
    pickedTheme.value = null
  }

  /** Resolves to true once the change is saved. */
  function setMemberColors(isAllowed: boolean): Promise<boolean> {
    return runMemberColorsChange(
      () => save({ areMemberColorsAllowed: isAllowed }),
      'The setting was not saved',
    )
  }

  return {
    colorTheme,
    areMemberColorsAllowed,
    isMemberColorsPending,
    pickColorTheme,
    setMemberColors,
  }
}
