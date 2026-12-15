import { buildAssetsURL } from '#internal/nuxt/paths'

const RESOURCE_TIMING_BUFFER_SIZE = 1000

export default defineNuxtPlugin({
  name: 'chunk-error-recovery',
  setup(nuxtApp) {
    const isReplyInProgress = useState<boolean>(
      REPLY_IN_PROGRESS_STATE_KEY,
      () => false,
    )
    const prefStorage = usePreferenceStorage()
    let isWaitingForReply = false
    let isReloading = false
    let hasNotified = false
    let hasRefreshedAssets = false
    const failedAssetUrls = new Set<string>()

    function raiseResourceTimingBuffer(): void {
      try {
        performance.setResourceTimingBufferSize(RESOURCE_TIMING_BUFFER_SIZE)
      } catch {
        return
      }
    }

    raiseResourceTimingBuffer()

    function readSessionStorage(): Storage | undefined {
      try {
        return window.sessionStorage
      } catch {
        return undefined
      }
    }

    async function refreshBrokenBuildAssets(): Promise<void> {
      if (hasRefreshedAssets) {
        return
      }

      hasRefreshedAssets = true

      try {
        const entries = performance.getEntriesByType(
          'resource',
        ) as PerformanceResourceTiming[]
        const urls = findBrokenBuildAssets(
          [
            ...entries,
            ...[...failedAssetUrls].map((name) => {
              return { name, decodedBodySize: 0 }
            }),
          ],
          buildAssetsURL(''),
          window.location.origin,
        )

        await refreshBuildAssets(urls)
      } catch {
        return
      }
    }

    async function reloadWithFreshAssets(path: string): Promise<void> {
      isReloading = true

      await refreshBrokenBuildAssets()

      reloadNuxtApp({ path, ttl: CHUNK_RELOAD_GUARD_MS })
    }

    function notifyOnce(title: string): void {
      if (hasNotified) {
        return
      }

      hasNotified = true
      useInfoMessage(title)
    }

    function recover(): void {
      if (isReloading) {
        return
      }

      const path = window.location.pathname + window.location.search
      const outcome = recoverFromChunkLoadError({
        isReplyInProgress: isReplyInProgress.value,
        hasUnsentDraft: !!prefStorage.getItem('chat_input')?.trim(),
        storage: readSessionStorage(),
        path,
        reload: () => {
          reloadWithFreshAssets(path)
        },
      })

      if (outcome === 'blocked') {
        refreshBrokenBuildAssets()
        notifyOnce('Besidka was updated. Reload the page to continue.')

        return
      }

      if (outcome !== 'deferred' || isWaitingForReply) {
        return
      }

      isWaitingForReply = true
      notifyOnce(
        'Besidka was updated. The page reloads when this reply finishes.',
      )

      const stopWatching = watch(isReplyInProgress, (inProgress) => {
        if (inProgress) {
          return
        }

        stopWatching()
        isWaitingForReply = false
        hasNotified = false
        recover()
      })
    }

    nuxtApp.hook('app:chunkError', ({ error }) => {
      if (!isChunkLoadError(error)) {
        return
      }

      for (const url of findUrlsInErrorMessage(error)) {
        failedAssetUrls.add(url)
      }

      recover()
    })

    return {
      provide: { recoverFromChunkError: recover },
    }
  },
})
