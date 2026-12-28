import type { ColorThemeChoice } from '#shared/utils/color-themes'
import {
  DEFAULT_COLOR_THEME_CHOICE,
  isSameColorTheme,
  parseColorThemeChoice,
} from '#shared/utils/color-themes'
import { COLOR_THEME_STORAGE_KEY } from '~/utils/color-theme-script'
import { parseError } from 'evlog'

interface ColorThemeSaves {
  /** Ends when every save so far has its answer. */
  queue: Promise<void>
  pendingCount: number
  /** What the account holds, to go back to when a save fails. */
  savedChoice: ColorThemeChoice | null
}

const colorThemeSaves = new WeakMap<object, ColorThemeSaves>()

function useColorThemeSaves(nuxtApp: object): ColorThemeSaves {
  let saves = colorThemeSaves.get(nuxtApp)

  if (!saves) {
    saves = {
      queue: Promise.resolve(),
      pendingCount: 0,
      savedChoice: null,
    }
    colorThemeSaves.set(nuxtApp, saves)
  }

  return saves
}

/**
 * The accent and the gray on `<html>` (docs/color-themes.md, section 5).
 * `colorTheme` is what the page shows: the person's own colors or the ones of
 * an organization. Null means that the page has no attributes, so it shows the
 * Besidka theme. `app/plugins/12.color-theme.ts` keeps it up to date.
 */
export function useColorTheme() {
  const colorTheme = useState<ColorThemeChoice | null>(
    'color-theme',
    () => null,
  )
  const saves = useColorThemeSaves(useNuxtApp())
  const { features } = useFeatures()
  const prefStorage = usePreferenceStorage()

  /** What the person has picked. Null while they have picked nothing. */
  const ownColorTheme = computed<ColorThemeChoice | null>(() => {
    return features.value?.hasOwnColorTheme
      ? features.value.colorTheme
      : null
  })

  /** What the script in the head has set before the first paint. */
  function readPageColorTheme(): ColorThemeChoice | null {
    return parseColorThemeChoice(document.documentElement.dataset)
  }

  function showColorTheme(choice: ColorThemeChoice | null): void {
    colorTheme.value = choice
  }

  /**
   * The copy lets a cached public page start in the right colors. It holds
   * the person's own colors, never the ones of an organization.
   */
  function rememberColorTheme(choice: ColorThemeChoice | null): void {
    if (!choice || isSameColorTheme(choice, DEFAULT_COLOR_THEME_CHOICE)) {
      prefStorage.removeItem(COLOR_THEME_STORAGE_KEY)

      return
    }

    prefStorage.setItem(
      COLOR_THEME_STORAGE_KEY,
      `${choice.accent} ${choice.neutral}`,
    )
  }

  /** The page and the copy in the browser follow through the plugin. */
  function applyOwnColorTheme(choice: ColorThemeChoice | null): void {
    if (!features.value) {
      return
    }

    features.value = {
      ...features.value,
      colorTheme: choice ?? DEFAULT_COLOR_THEME_CHOICE,
      hasOwnColorTheme: choice !== null,
    }
  }

  async function saveColorTheme(
    choice: ColorThemeChoice | null,
  ): Promise<void> {
    if (
      !features.value
      || !isSameColorTheme(choice, ownColorTheme.value)
      || isSameColorTheme(choice, saves.savedChoice)
    ) {
      return
    }

    try {
      await $fetch('/api/v1/profiles/settings', {
        method: 'PATCH',
        body: { colorTheme: choice },
      })
      saves.savedChoice = choice
    } catch (exception) {
      if (
        !features.value
        || !isSameColorTheme(choice, ownColorTheme.value)
      ) {
        return
      }

      applyOwnColorTheme(saves.savedChoice)

      const parsedException = parseError(exception)

      useErrorMessage(
        parsedException.message || 'Failed to save the color theme.',
        parsedException.why,
      )
    }
  }

  /**
   * The page changes at once. The saves go one after another, so the account
   * ends with the last choice, and a choice that was replaced while it waited
   * is not sent. Null goes back to no own colors.
   */
  async function setColorTheme(
    choice: ColorThemeChoice | null,
  ): Promise<void> {
    if (isSameColorTheme(choice, ownColorTheme.value)) {
      return
    }

    if (saves.pendingCount === 0) {
      saves.savedChoice = ownColorTheme.value
    }

    saves.pendingCount += 1
    applyOwnColorTheme(choice)
    saves.queue = saves.queue
      .then(() => saveColorTheme(choice))
      .finally(() => {
        saves.pendingCount -= 1
      })

    await saves.queue
  }

  return {
    colorTheme: readonly(colorTheme),
    ownColorTheme,
    showColorTheme,
    readPageColorTheme,
    rememberColorTheme,
    setColorTheme,
  }
}
