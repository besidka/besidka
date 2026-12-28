import type { ColorThemeChoice } from '#shared/utils/color-themes'
import {
  DEFAULT_COLOR_THEME_CHOICE,
  isSameColorTheme,
  parseColorThemeChoice,
} from '#shared/utils/color-themes'
import { COLOR_THEME_STORAGE_KEY } from '~/utils/color-theme-script'
import { parseError } from 'evlog'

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
  const lastRequestToken = useState<number>(
    'color-theme:request-token',
    () => 0,
  )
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

  async function setColorTheme(choice: ColorThemeChoice): Promise<void> {
    const previousChoice = colorTheme.value

    if (isSameColorTheme(choice, previousChoice)) {
      return
    }

    const requestToken = lastRequestToken.value + 1

    lastRequestToken.value = requestToken
    applySavedColorTheme(choice)

    try {
      await $fetch('/api/v1/profiles/settings', {
        method: 'PATCH',
        body: { colorTheme: choice },
      })
    } catch (exception) {
      if (lastRequestToken.value !== requestToken) {
        return
      }

      applySavedColorTheme(previousChoice)

      const parsedException = parseError(exception)

      useErrorMessage(
        parsedException.message || 'Failed to save the color theme.',
        parsedException.why,
      )
    }
  }

  return {
    colorTheme: readonly(colorTheme),
    applyColorTheme,
    readPageColorTheme,
    rememberColorTheme,
    setColorTheme,
  }
}
