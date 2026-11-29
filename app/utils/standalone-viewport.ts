export const VIEWPORT_HEAL_MIN_SHORTFALL_PX = 80
export const VIEWPORT_HEAL_RESTORE_TIMEOUT_MS = 600
export const VIEWPORT_HEAL_MIN_RESTORE_DELAY_MS = 50

const VIEWPORT_FIT_PATTERN = /viewport-fit=([^,\s]+)/

interface StandaloneViewportHealInput {
  persisted: boolean
  innerHeight: number
  innerWidth: number
  tallestHeight: number
  tallestWidth: number
  hasTextEntryFocus: boolean
}

export function isIosStandaloneWebApp(): boolean {
  if (!import.meta.client || typeof window === 'undefined') {
    return false
  }

  const isIosStandalone
    = (navigator as Navigator & { standalone?: boolean }).standalone === true

  return isIosStandalone
    && window.matchMedia('(display-mode: standalone)').matches
}

export function shouldHealStandaloneViewport(
  input: StandaloneViewportHealInput,
): boolean {
  if (!input.persisted || input.hasTextEntryFocus) {
    return false
  }

  if (input.innerWidth !== input.tallestWidth) {
    return false
  }

  const shortfall = input.tallestHeight - input.innerHeight

  return shortfall >= VIEWPORT_HEAL_MIN_SHORTFALL_PX
}

export function getViewportFitNudgeContent(content: string): string {
  const match = VIEWPORT_FIT_PATTERN.exec(content)

  if (!match) {
    return `${content}, viewport-fit=cover`
  }

  const nextValue = match[1] === 'cover' ? 'auto' : 'cover'

  return content.replace(VIEWPORT_FIT_PATTERN, `viewport-fit=${nextValue}`)
}

/**
 * Changes the viewport meta once and puts the exact original string back
 * after WebKit answers with a visual viewport `resize`, or after the timeout.
 * A resize that arrives within the minimum restore delay is ignored, because
 * it can be left over from the bfcache restore and would undo the nudge
 * before WebKit acts on it.
 * Only a real content change that is restored later makes WebKit re-measure
 * the layout viewport. See docs/chats/ios-keyboard.md (BES-481).
 */
export function nudgeViewportFit(
  meta: HTMLMetaElement,
  viewport: VisualViewport | null,
  timeoutMs: number = VIEWPORT_HEAL_RESTORE_TIMEOUT_MS,
): Promise<void> {
  const original = meta.content

  const startedAt = performance.now()

  meta.content = getViewportFitNudgeContent(original)

  return new Promise((resolve) => {
    let isRestored = false
    let timer: ReturnType<typeof setTimeout> | null = null

    function restoreAfterResize() {
      if (performance.now() - startedAt < VIEWPORT_HEAL_MIN_RESTORE_DELAY_MS) {
        return
      }

      restore()
    }

    function restore() {
      if (isRestored) {
        return
      }

      isRestored = true
      meta.content = original
      viewport?.removeEventListener('resize', restoreAfterResize)

      if (timer !== null) {
        clearTimeout(timer)
      }

      resolve()
    }

    viewport?.addEventListener('resize', restoreAfterResize)
    timer = setTimeout(restore, timeoutMs)
  })
}
