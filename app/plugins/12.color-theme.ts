import { START_LOCATION } from 'vue-router'
import { COLOR_THEME_SCRIPT } from '~/utils/color-theme-script'

/**
 * Keeps the colors still while a page loads. The server writes the attributes
 * on a page that it makes for a person. A cached public page takes them from
 * the copy in the browser, and what the account answers later changes only
 * that copy: the page itself follows with the next navigation.
 */
export default defineNuxtPlugin({
  name: 'color-theme',
  dependsOn: ['features'],
  setup(nuxtApp) {
    const { features } = useFeatures()
    const {
      colorTheme,
      applyColorTheme,
      readPageColorTheme,
      rememberColorTheme,
    } = useColorTheme()

    useHead({
      htmlAttrs: {
        'data-accent': () => colorTheme.value?.accent,
        'data-neutral': () => colorTheme.value?.neutral,
      },
    })

    const savedColorTheme = computed(() => {
      return features.value?.colorTheme ?? null
    })

    if (import.meta.server) {
      useHead({
        script: [{
          key: 'color-theme',
          innerHTML: COLOR_THEME_SCRIPT,
          tagPriority: 'critical',
        }],
      })
      applyColorTheme(savedColorTheme.value)

      return
    }

    let isPageCached = Boolean(nuxtApp.payload.isCached)

    if (!colorTheme.value) {
      applyColorTheme(readPageColorTheme())
    }

    watch(savedColorTheme, (choice) => {
      if (!choice) {
        return
      }

      if (isPageCached) {
        rememberColorTheme(choice)
      } else {
        applyColorTheme(choice)
      }
    }, { immediate: true })

    useRouter().afterEach((to, from, failure) => {
      if (
        !isPageCached
        || failure
        || from === START_LOCATION
        || to.path === from.path
      ) {
        return
      }

      isPageCached = false

      if (savedColorTheme.value) {
        applyColorTheme(savedColorTheme.value)
      }
    })

    const { user } = useAuth()

    watch(() => user.value?.id ?? null, (nextUserId, previousUserId) => {
      if (previousUserId && !nextUserId) {
        applyColorTheme(null)
      }
    })
  },
})
