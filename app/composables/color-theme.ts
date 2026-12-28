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
 * The accent and the gray on `<html>` (docs/color-themes.md, section 5). The
 * account holds the choice. Null means that the page has no attributes, so it
 * shows the Besidka theme.
 */
export function useColorTheme() {
  const colorTheme = useState<ColorThemeChoice | null>(
    'color-theme',
    () => null,
  )
  const saves = useColorThemeSaves(useNuxtApp())
  const { features } = useFeatures()
  const prefStorage = usePreferenceStorage()

  /** What the script in the head has set before the first paint. */
  function readPageColorTheme(): ColorThemeChoice | null {
    return parseColorThemeChoice(document.documentElement.dataset)
  }

  /** The copy lets a cached public page start in the right colors. */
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

  function applyColorTheme(choice: ColorThemeChoice | null): void {
    colorTheme.value = choice
    rememberColorTheme(choice)
  }

  function applySavedColorTheme(choice: ColorThemeChoice | null): void {
    applyColorTheme(choice)

    if (features.value) {
      features.value = { ...features.value, colorTheme: choice }
    }
  }

  async function saveColorTheme(choice: ColorThemeChoice): Promise<void> {
    if (
      !isSameColorTheme(choice, colorTheme.value)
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
      if (!isSameColorTheme(choice, colorTheme.value)) {
        return
      }

      applySavedColorTheme(saves.savedChoice)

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
   * is not sent.
   */
  async function setColorTheme(choice: ColorThemeChoice): Promise<void> {
    if (isSameColorTheme(choice, colorTheme.value)) {
      return
    }

    if (saves.pendingCount === 0) {
      saves.savedChoice = colorTheme.value
    }

    saves.pendingCount += 1
    applySavedColorTheme(choice)
    saves.queue = saves.queue
      .then(() => saveColorTheme(choice))
      .finally(() => {
        saves.pendingCount -= 1
      })

    await saves.queue
  }

  return {
    colorTheme: readonly(colorTheme),
    applyColorTheme,
    readPageColorTheme,
    rememberColorTheme,
    setColorTheme,
  }
}
