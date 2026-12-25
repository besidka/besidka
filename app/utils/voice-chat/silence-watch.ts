import type { VoiceTransportEvent } from '~/utils/voice-chat/transport'

const STANDBY_AFTER_MS = 60_000

/**
 * The standby of a provider that has none: a minute without speech counts as
 * one, so the call can end by itself. The price does not change.
 */
export function createSilenceWatch(input: {
  onEvent: (event: VoiceTransportEvent) => void
  /** The user waits for an answer, which is no silence. */
  isAnswerDue: () => boolean
}) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let isStandby = false

  function restart(): void {
    clearTimeout(timer)

    if (isStandby) {
      isStandby = false
      input.onEvent({ type: 'active' })
    }

    timer = setTimeout(() => {
      if (input.isAnswerDue()) {
        restart()

        return
      }

      isStandby = true
      input.onEvent({ type: 'standby' })
    }, STANDBY_AFTER_MS)
  }

  return {
    /** Somebody speaks, or the call has just started. */
    restart,
    stop() {
      clearTimeout(timer)
    },
  }
}
