import type { ThemePreference } from '~/types/favicon.d'

export const useThemeToggle = () => {
  const colorMode = useColorMode()
  const { isIos } = useDevice()

  const pending = useState<boolean>('theme-toggle:pending', () => false)

  const currentPreference = computed<ThemePreference>(() => {
    return colorMode.preference as ThemePreference
  })

  async function reloadStandaloneApp() {
    if (!isIos || !useCookieConsent().isAllowed('preferences')) {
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
    if (preference === currentPreference.value) {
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
    currentPreference,
    pending,
    setPreference,
    toggle,
  }
}
