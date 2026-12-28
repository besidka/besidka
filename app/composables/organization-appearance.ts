import type { OrganizationDetail } from '#shared/types/organizations.d'
import type {
  ColorThemeChoice,
  ForcedColorMode,
  SpaceColors,
} from '#shared/utils/color-themes'
import {
  DEFAULT_COLOR_THEME_CHOICE,
  isSameColorTheme,
} from '#shared/utils/color-themes'

/** Every change of the colors adds a line to the history. */
export function getOrganizationAppearanceHistoryKey(slug: string): string {
  return `organization-appearance-history:${slug}`
}

/**
 * Shows what was picked while it is saved. The arrow keys pick one value after
 * another, so one save runs at a time, and a value that was replaced while it
 * waited is not sent.
 */
function useQueuedPick<Value>(
  savedValue: () => Value,
  isSame: (first: Value, second: Value) => boolean,
  save: (value: Value) => Promise<boolean>,
) {
  const picked = shallowRef<{ value: Value } | null>(null)
  let isSaving = false

  const value = computed<Value>(() => {
    return picked.value ? picked.value.value : savedValue()
  })

  async function pick(nextValue: Value): Promise<void> {
    picked.value = { value: nextValue }

    if (isSaving) {
      return
    }

    isSaving = true

    let lastSaved = savedValue()

    while (!isSame(value.value, lastSaved)) {
      const waiting = value.value

      if (!await save(waiting)) {
        break
      }

      lastSaved = waiting
    }

    isSaving = false
    picked.value = null
  }

  return { value, pick }
}

/**
 * The look of an organization, for the page of its owners and admins (BES-839,
 * BES-840). It comes with the features, so a change shows at once.
 */
export function useOrganizationAppearance(
  organization: () => OrganizationDetail,
) {
  const { features, refreshFeatures } = useFeatures()
  const { run: runLookChange } = useOrganizationChange()
  const {
    isPending: isMemberColorsPending,
    run: runMemberColorsChange,
  } = useOrganizationChange()

  const savedColors = computed<SpaceColors>(() => {
    return features.value?.spaces.find(({ id }) => id === organization().id)
      ?? {
        colorTheme: DEFAULT_COLOR_THEME_CHOICE,
        areMemberColorsAllowed: true,
        colorMode: null,
      }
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

  const { value: colorTheme, pick: pickColorTheme }
    = useQueuedPick<ColorThemeChoice>(
      () => savedColors.value.colorTheme,
      isSameColorTheme,
      choice => runLookChange(
        () => save({ colorTheme: choice }),
        'The color theme was not saved',
      ),
    )

  const { value: colorMode, pick: pickColorMode }
    = useQueuedPick<ForcedColorMode | null>(
      () => savedColors.value.colorMode,
      (first, second) => first === second,
      mode => runLookChange(
        () => save({ colorMode: mode }),
        'The light or dark mode was not saved',
      ),
    )

  /** Resolves to true once the change is saved. */
  function setMemberColors(isAllowed: boolean): Promise<boolean> {
    return runMemberColorsChange(
      () => save({ areMemberColorsAllowed: isAllowed }),
      'The setting was not saved',
    )
  }

  return {
    colorTheme,
    colorMode,
    areMemberColorsAllowed,
    isMemberColorsPending,
    pickColorTheme,
    pickColorMode,
    setMemberColors,
  }
}
