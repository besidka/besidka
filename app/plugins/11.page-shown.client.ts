import type { RouteLocationNormalized } from 'vue-router'

/**
 * Calls `page:shown` when the page of the current route is on the screen.
 *
 * `page:finish` is too early for that when the next page has another layout.
 * The page is ready then, but its layout can still wait for a lazy component,
 * and the page that is left stays on the screen until the layout is ready.
 * `app/app.vue` calls `layout:shown` when a new layout takes its place.
 */
export default defineNuxtPlugin({
  name: 'page-shown',
  setup(nuxtApp) {
    const { currentRoute } = useRouter()
    let shownLayout: string | undefined

    function getLayout({ meta }: RouteLocationNormalized): string {
      return String(unref(meta.layout) ?? 'default')
    }

    nuxtApp.hook('layout:shown', async () => {
      shownLayout = getLayout(currentRoute.value)
      await nuxtApp.callHook('page:shown')
    })

    async function onPageReady(): Promise<void> {
      if (getLayout(currentRoute.value) === shownLayout) {
        await nuxtApp.callHook('page:shown')
      }
    }

    nuxtApp.hook('page:finish', onPageReady)
    nuxtApp.hook('page:loading:end', onPageReady)
  },
})
