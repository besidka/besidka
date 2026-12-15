import type { MaybeRefOrGetter } from 'vue'

export const NEAR_VIEWPORT_ATTRIBUTE = 'data-near-viewport'

/**
 * Marks the rows of a scroll container that are inside or close to its
 * visible area with `data-near-viewport`. The model picker rows use
 * `content-visibility: auto` on touch screens to skip the work for rows out
 * of view, but that also clips painting and hit testing to each row box and
 * would cut the 48x48 tap area of the row buttons. Marked rows drop the
 * containment, so the rows a user can tap behave like plain rows.
 *
 * Only runs on devices without hover, where the containment applies. Rows
 * added later (filters, a gateway catalog) are picked up through a mutation
 * observer, which re-observes the current rows once per animation frame, so
 * icons mounting or a keystroke in a long catalog cost one pass.
 */
export function useNearViewportRows(
  target: MaybeRefOrGetter<HTMLElement | null | undefined>,
  rowSelector: string,
) {
  function canObserve(): boolean {
    return typeof window !== 'undefined'
      && typeof IntersectionObserver !== 'undefined'
      && typeof MutationObserver !== 'undefined'
      && !!window.matchMedia?.('(hover: none)')?.matches
  }

  watch(() => toValue(target), (element, _previous, onCleanup) => {
    if (!element || !canObserve()) {
      return
    }

    const root = element

    const intersectionObserver = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        entry.target.toggleAttribute(
          NEAR_VIEWPORT_ATTRIBUTE,
          entry.isIntersecting,
        )
      }
    }, { root, rootMargin: '50% 0px' })

    function observeRows() {
      intersectionObserver.disconnect()

      for (const row of root.querySelectorAll(rowSelector)) {
        intersectionObserver.observe(row)
      }
    }

    let frame: number | null = null

    function scheduleObserveRows() {
      if (frame !== null) {
        return
      }

      if (typeof requestAnimationFrame !== 'function') {
        observeRows()

        return
      }

      frame = requestAnimationFrame(() => {
        frame = null
        observeRows()
      })
    }

    const mutationObserver = new MutationObserver(scheduleObserveRows)

    observeRows()
    mutationObserver.observe(root, { childList: true, subtree: true })

    onCleanup(() => {
      if (frame !== null) {
        cancelAnimationFrame(frame)
      }

      mutationObserver.disconnect()
      intersectionObserver.disconnect()
    })
  }, { immediate: true, flush: 'post' })
}
