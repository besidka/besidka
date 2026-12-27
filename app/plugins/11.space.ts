import { SPACE_HEADER } from '#shared/utils/spaces'

/**
 * Every request to `/api/v1/` names the space of the page. The server never
 * guesses it: a request without a name works in the personal space.
 *
 * In the browser the plugin wraps `fetch`, because `$fetch`, `useFetch` and
 * the chat transport all end there. On the server Nuxt copies the headers of
 * the page request to each internal one, so the name goes there.
 */
export default defineNuxtPlugin({
  name: 'space',
  dependsOn: ['features'],
  setup(nuxtApp) {
    const { features } = useFeatures()
    const { spaceId, spaces, dropSpace, saveSpace } = useSpace()

    if (spaceId.value === undefined && features.value) {
      spaceId.value = features.value.activeSpaceId
    }

    if (import.meta.server) {
      const headers = useRequestEvent()?.headers

      watch(spaceId, (id) => {
        if (id) {
          headers?.set(SPACE_HEADER, id)
        } else {
          headers?.delete(SPACE_HEADER)
        }
      }, { immediate: true, flush: 'sync' })

      return
    }

    const browserFetch = globalThis.fetch
    let isDropped = false

    globalThis.fetch = async (input, init) => {
      const requestSpaceId = spaceId.value
      const response = await browserFetch(
        input,
        withSpaceHeader(input, init, requestSpaceId, location.origin),
      )

      if (
        requestSpaceId
        && !isDropped
        && await isSpaceUnavailableResponse(response)
      ) {
        isDropped = true
        dropSpace()
      }

      return response
    }

    nuxtApp.hook('features:changed', (payload) => {
      const isKnown = !spaceId.value
        || payload.spaces.some(space => space.id === spaceId.value)

      if (spaceId.value === undefined) {
        spaceId.value = payload.activeSpaceId
      } else if (!isKnown) {
        dropSpace()
      }
    })

    nuxtApp.hook('app:mounted', async () => {
      const savedSpaceId = features.value?.activeSpaceId ?? null

      if (!spaces.value.length || spaceId.value === savedSpaceId) {
        return
      }

      try {
        await saveSpace()
      } catch {
        return
      }
    })
  },
})
