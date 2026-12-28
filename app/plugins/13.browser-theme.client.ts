import type { FaviconTheme } from '~/types/favicon.d'
import { DEFAULT_COLOR_THEME_CHOICE } from '#shared/utils/color-themes'

const THEME_ATTRIBUTES = ['data-theme', 'data-accent', 'data-neutral']

/** The keys of the links in nuxt.config.ts, so these replace them. */
const FAVICON_LINKS = [
  { key: 'favicon-ico', rel: 'shortcut icon' },
  { key: 'favicon-png', rel: 'icon' },
  { key: 'favicon-svg', rel: 'icon' },
] as const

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
    const { favicon, setFavicon } = useThemeFavicon()
    const darkSystem = window.matchMedia('(prefers-color-scheme: dark)')

    function update() {
      const theme: FaviconTheme
        = root.dataset.theme === 'dark' ? 'dark' : 'light'
      const accent = root.dataset.accent
      const hasOwnAccent
        = accent && accent !== DEFAULT_COLOR_THEME_CHOICE.accent
      const isDimmed = theme === 'light' && darkSystem.matches
      const styles = getComputedStyle(root)

      const previousBarColor = barColor.value

      barColor.value = styles
        .getPropertyValue(isDimmed ? '--color-page-dimmed' : '--color-page')
        .trim()

      if (previousBarColor && previousBarColor !== barColor.value) {
        repaintIosBar(barColor.value)
      }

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
      link: FAVICON_LINKS.map(({ key, rel }) => {
        return {
          key,
          rel,
          type: 'image/svg+xml',
          href: () => favicon.value,
        }
      }),
    })

    new MutationObserver(update).observe(root, {
      attributes: true,
      attributeFilter: THEME_ATTRIBUTES,
    })
    darkSystem.addEventListener('change', update)
    update()
  },
})
