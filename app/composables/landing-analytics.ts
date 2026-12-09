import type {
  ClientLandingEventName,
  LandingEventData,
  LandingTrackOptions,
} from '#shared/types/analytics.d'

export function useLandingAnalytics() {
  const { utm: firstTouchUtm } = useUtmAttribution()

  function readLandingUtm(event: ClientLandingEventName) {
    if (event !== 'landing_page_view') {
      return undefined
    }

    const utm = hasUtmParams(firstTouchUtm.value)
      ? firstTouchUtm.value
      : sanitizeUtmParams(new URLSearchParams(window.location.search))

    if (!hasUtmParams(utm)) {
      return undefined
    }

    return utm
  }

  function track(
    event: ClientLandingEventName,
    data?: LandingEventData,
    options?: LandingTrackOptions,
  ): void {
    if (import.meta.server) {
      return
    }

    $fetch('/api/v1/events', {
      method: 'POST',
      body: {
        event,
        path: options?.path ?? window.location.pathname,
        target: data?.target,
        value: data?.value,
        trigger: data?.trigger,
        watchedSeconds: data?.watchedSeconds,
        durationSeconds: data?.durationSeconds,
        completionPercent: data?.completionPercent,
        endReason: data?.endReason,
        utm: readLandingUtm(event),
      },
      keepalive: options?.keepalive,
    }).catch(() => {})
  }

  return { track }
}
