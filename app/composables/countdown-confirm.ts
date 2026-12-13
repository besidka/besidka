import type { MaybeRefOrGetter } from 'vue'

export interface CountdownConfirmOptions {
  /**
   * What happens when the countdown ends, for screen readers and the
   * active label, for example "Deleting your photo".
   */
  actionText: MaybeRefOrGetter<string>
  cancelText?: MaybeRefOrGetter<string>
  seconds?: MaybeRefOrGetter<number>
  disabled?: MaybeRefOrGetter<boolean | null | undefined>
  onConfirm: () => void
  onStart?: () => void
  onCancel?: () => void
}

/**
 * The 5-second "press again to cancel" confirm behind every Remove and
 * Delete control (`docs/ui/remove-vs-delete.md`). `UiCountdownButton` uses
 * it for buttons, and menu rows use it directly inside a daisyUI `menu`.
 */
export function useCountdownConfirm(options: CountdownConfirmOptions) {
  const { hapticWarning, hapticLight } = useHaptics()

  const seconds = computed<number>(() => {
    return toValue(options.seconds) ?? 5
  })
  const cancelText = computed<string>(() => {
    return toValue(options.cancelText) ?? 'Cancel'
  })

  const isCounting = shallowRef<boolean>(false)
  const secondsLeft = shallowRef<number>(seconds.value)
  const announcement = shallowRef<string>('')

  let tickTimer: ReturnType<typeof setInterval> | null = null
  let endTimer: ReturnType<typeof setTimeout> | null = null

  const activeLabel = computed<string>(() => {
    return `${toValue(options.actionText)} in ${secondsLeft.value}. `
      + `Press again to ${cancelText.value.toLowerCase()}.`
  })

  function clearTimers() {
    if (tickTimer) {
      clearInterval(tickTimer)
      tickTimer = null
    }

    if (endTimer) {
      clearTimeout(endTimer)
      endTimer = null
    }
  }

  function reset() {
    clearTimers()
    isCounting.value = false
    secondsLeft.value = seconds.value
  }

  function finish() {
    reset()
    announcement.value = `${toValue(options.actionText)}.`
    options.onConfirm()
  }

  function start() {
    if (toValue(options.disabled) || isCounting.value) {
      return
    }

    secondsLeft.value = seconds.value
    isCounting.value = true
    announcement.value = `${toValue(options.actionText)} in `
      + `${seconds.value} seconds. Press the button again to `
      + `${cancelText.value.toLowerCase()}.`
    hapticWarning()
    options.onStart?.()

    tickTimer = setInterval(() => {
      secondsLeft.value = Math.max(secondsLeft.value - 1, 1)
    }, 1000)
    endTimer = setTimeout(finish, seconds.value * 1000)
  }

  function cancel() {
    if (!isCounting.value) {
      return
    }

    reset()
    announcement.value = 'Canceled.'
    hapticLight()
    options.onCancel?.()
  }

  function toggle() {
    if (toValue(options.disabled)) {
      return
    }

    if (isCounting.value) {
      cancel()

      return
    }

    start()
  }

  function onEscape(event: KeyboardEvent) {
    if (!isCounting.value) {
      return
    }

    event.preventDefault()
    event.stopPropagation()
    cancel()
  }

  watch(() => toValue(options.disabled), (disabled) => {
    if (disabled) {
      reset()
    }
  })

  tryOnScopeDispose(() => {
    clearTimers()
  })

  return {
    isCounting,
    secondsLeft,
    seconds,
    cancelText,
    announcement,
    activeLabel,
    start,
    cancel,
    toggle,
    reset,
    onEscape,
  }
}
