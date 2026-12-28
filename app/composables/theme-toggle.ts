import type { ThemePreference } from '~/types/favicon.d'

export const useThemeToggle = () => {
  const colorMode = useColorMode()
  const { isIos } = useDevice()

  const pending = useState<boolean>('theme-toggle:pending', () => false)

  const currentPreference = computed<ThemePreference>(() => {
    return colorMode.preference as ThemePreference
  })

  /** False in a space that is only light or only dark (BES-840). */
  const canChangeMode = computed<boolean>(() => !colorMode.forced)

  /** Before iOS 26 the installed app reads its bar color only at load. */
  async function reloadStandaloneApp() {
    if (
      !isIos
      || canRepaintIosBar(navigator.userAgent)
      || !useCookieConsent().isAllowed('preferences')
    ) {
      return
    }

    pending.value = true
    await nextTick()

    setTimeout(() => {
      reloadNuxtApp({
        force: true,
      })
    }, 500)
  }

  function setPreference(preference: ThemePreference) {
    if (!canChangeMode.value || preference === currentPreference.value) {
      return
    }

    colorMode.preference = preference
    requestPersistence()
    reloadStandaloneApp()
  }

  function toggle() {
    const nextPreference: ThemePreference
      = currentPreference.value === 'light'
        ? 'dark'
        : currentPreference.value === 'dark'
          ? 'system'
          : 'light'

    setPreference(nextPreference)
  }

  return {
    canChangeMode,
    currentPreference,
    pending,
    setPreference,
    toggle,
  }
}
