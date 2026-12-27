import type { FaviconTheme } from '~/types/favicon.d'
import { DEFAULT_COLOR_THEME_CHOICE } from '#shared/utils/color-themes'

const THEME_ATTRIBUTES = ['data-theme', 'data-accent', 'data-neutral']

/**
 * The bar of the browser or of the installed app and the tab icon follow the
 * colors on the page. The colors come from the page tokens after an attribute
 * of `<html>` changes, so each theme needs no copy of its colors here.
 */
export default defineNuxtPlugin({
  name: 'browser-theme',
  dependsOn: ['color-theme'],
  setup() {
    const root = document.documentElement
    const barColor = shallowRef<string>('')
    const { setFavicon } = useThemeFavicon()
    const darkSystem = window.matchMedia('(prefers-color-scheme: dark)')

    function update() {
      const theme: FaviconTheme
        = root.dataset.theme === 'dark' ? 'dark' : 'light'
      const accent = root.dataset.accent
      const hasOwnAccent
        = accent && accent !== DEFAULT_COLOR_THEME_CHOICE.accent
      const isDimmed = theme === 'light' && darkSystem.matches
      const styles = getComputedStyle(root)

      barColor.value = styles
        .getPropertyValue(isDimmed ? '--color-page-dimmed' : '--color-page')
        .trim()
      setFavicon(
        theme,
        hasOwnAccent
          ? styles.getPropertyValue('--color-accent').trim()
          : undefined,
      )
    }

    useHead({
      meta: [{
        name: 'theme-color',
        content: () => barColor.value || undefined,
      }],
    })

    new MutationObserver(update).observe(root, {
      attributes: true,
      attributeFilter: THEME_ATTRIBUTES,
    })
    darkSystem.addEventListener('change', update)
    update()
  },
})
