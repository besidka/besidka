import type { ForcedColorMode } from '#shared/utils/color-themes'
import { START_LOCATION } from 'vue-router'

/** The type of the module does not let `value` change, only its own code. */
type WritableColorMode = {
  -readonly [Key in keyof ReturnType<typeof useColorMode>]:
  ReturnType<typeof useColorMode>[Key]
}

/**
 * Keeps a space that is only light or only dark in that mode (BES-840,
 * docs/color-themes.md, section 5.6). The module `@nuxtjs/color-mode` takes a
 * forced mode from its state, where only the route can set one, so this plugin
 * sets the same state for the open space. The person's own choice is not
 * touched.
 */
export default defineNuxtPlugin({
  name: 'color-mode-of-space',
  dependsOn: ['features', 'space'],
  setup(nuxtApp) {
    const colorMode = useColorMode() as WritableColorMode
    const pageSpace = usePageSpace()
    const forcedMode = useState<ForcedColorMode | null>(
      'color-mode-of-space',
      () => null,
    )
    const nextMode = computed<ForcedColorMode | null>(() => {
      return pageSpace.value?.colorMode ?? null
    })

    /** The script in the head reads it before the first paint. */
    useHead({
      htmlAttrs: {
        'data-color-mode-forced': () => forcedMode.value ?? undefined,
      },
    })

    function readOwnMode(): string {
      if (colorMode.preference !== 'system' || import.meta.server) {
        return colorMode.preference
      }

      return window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
    }

    function showMode(mode: ForcedColorMode | null): void {
      if (mode === forcedMode.value) {
        return
      }

      forcedMode.value = mode
      colorMode.forced = mode !== null
      colorMode.value = mode ?? readOwnMode()
    }

    if (import.meta.server) {
      /** A chat of another space changes the space while the page is made. */
      watch(nextMode, showMode, { immediate: true, flush: 'sync' })

      return
    }

    let isNavigating = false

    watch(nextMode, (mode) => {
      if (!isNavigating) {
        showMode(mode)
      }
    }, { immediate: true })

    useRouter().afterEach((to, from, failure) => {
      if (failure) {
        return
      }

      isNavigating = from !== START_LOCATION && to.path !== from.path

      /** The module has just taken the forced mode back, as on each route. */
      if (forcedMode.value) {
        colorMode.forced = true
        colorMode.value = forcedMode.value
      }
    })

    /** The page that is left keeps its mode until the next one shows. */
    function finishNavigation(): void {
      isNavigating = false
      showMode(nextMode.value)
    }

    nuxtApp.hook('page:finish', finishNavigation)
    nuxtApp.hook('page:loading:end', finishNavigation)
  },
})
