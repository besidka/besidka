import type { ColorThemeChoice } from '#shared/utils/color-themes'
import { START_LOCATION } from 'vue-router'
import { resolveColorTheme } from '#shared/utils/color-themes'
import { COLOR_THEME_SCRIPT } from '~/utils/color-theme-script'

/**
 * Keeps the colors still while a page loads. The server writes the attributes
 * on a page that it makes for a person. A cached public page takes them from
 * the copy in the browser, and what the account answers later changes only
 * that copy: the page itself follows with the next navigation. For a visitor
 * the answer is null, which removes the copy that an ended session left.
 */
export default defineNuxtPlugin({
  name: 'color-theme',
  dependsOn: ['features', 'space'],
  setup(nuxtApp) {
    const { features } = useFeatures()
    const pageSpace = usePageSpace()
    const {
      colorTheme,
      showColorTheme,
      readPageColorTheme,
      rememberColorTheme,
    } = useColorTheme()

    useHead({
      htmlAttrs: {
        'data-accent': () => colorTheme.value?.accent,
        'data-neutral': () => colorTheme.value?.neutral,
      },
    })

    /** Undefined until the features are loaded. */
    const nextColorTheme = computed<ColorThemeChoice | null | undefined>(() => {
      return features.value
        ? resolveColorTheme(features.value, pageSpace.value)
        : undefined
    })

    if (import.meta.server) {
      useHead({
        script: [{
          key: 'color-theme',
          innerHTML: COLOR_THEME_SCRIPT,
          tagPriority: 'critical',
        }],
      })

      /** A chat of another space changes the space while the page is made. */
      watch(nextColorTheme, (choice) => {
        showColorTheme(choice ?? null)
      }, { immediate: true, flush: 'sync' })

      return
    }

    let isWaitingForNavigation = !colorTheme.value
      || Boolean(nuxtApp.payload.isCached)

    if (!colorTheme.value) {
      showColorTheme(readPageColorTheme())
      rememberColorTheme(colorTheme.value)
    }

    watch(() => features.value?.colorTheme, (choice) => {
      if (choice !== undefined) {
        rememberColorTheme(choice)
      }
    }, { immediate: true })

    let isNavigating = false

    /**
     * `useHead` is a frame late and waits for the end of a navigation. A space
     * can bring other colors together with another mode, and `<html>` gets the
     * mode at once, so the colors do not wait either.
     */
    function writeColorTheme(): void {
      const { dataset } = document.documentElement

      if (!colorTheme.value) {
        delete dataset.accent
        delete dataset.neutral

        return
      }

      dataset.accent = colorTheme.value.accent
      dataset.neutral = colorTheme.value.neutral
    }

    watch(nextColorTheme, (choice) => {
      if (choice === undefined || isWaitingForNavigation) {
        return
      }

      showColorTheme(choice)

      if (!isNavigating) {
        writeColorTheme()
      }
    }, { immediate: true })

    useRouter().afterEach((to, from, failure) => {
      if (!failure) {
        isNavigating = from !== START_LOCATION && to.path !== from.path
      }

      if (
        !isWaitingForNavigation
        || failure
        || from === START_LOCATION
        || to.path === from.path
      ) {
        return
      }

      isWaitingForNavigation = false

      if (nextColorTheme.value !== undefined) {
        showColorTheme(nextColorTheme.value)
      }
    })

    /** The page that is left keeps its colors until the next one shows. */
    function finishNavigation(): void {
      isNavigating = false
      writeColorTheme()
    }

    nuxtApp.hook('page:finish', finishNavigation)
    nuxtApp.hook('page:loading:end', finishNavigation)

    const { user } = useAuth()

    watch(() => user.value?.id ?? null, (nextUserId, previousUserId) => {
      if (previousUserId && !nextUserId) {
        showColorTheme(null)
        rememberColorTheme(null)
      }
    })
  },
})
