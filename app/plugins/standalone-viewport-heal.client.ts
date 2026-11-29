export default defineNuxtPlugin(() => {
  if (!isIosStandaloneWebApp()) {
    return
  }

  let tallestHeight = 0
  let tallestWidth = 0
  let isNudging = false

  function recordTallestViewport() {
    if (isTextEntryElement(document.activeElement)) {
      return
    }

    const isNewWidth = window.innerWidth !== tallestWidth
    const isTaller = window.innerHeight > tallestHeight

    if (isNewWidth || isTaller) {
      tallestHeight = window.innerHeight
      tallestWidth = window.innerWidth
    }
  }

  async function healViewport() {
    const meta = document.querySelector<HTMLMetaElement>(
      'meta[name="viewport"]',
    )

    if (!meta || isNudging) {
      return
    }

    isNudging = true

    try {
      await nudgeViewportFit(meta, window.visualViewport)
    } finally {
      isNudging = false
    }
  }

  function handlePageShow(event: PageTransitionEvent) {
    const shouldHeal = shouldHealStandaloneViewport({
      persisted: event.persisted,
      innerHeight: window.innerHeight,
      innerWidth: window.innerWidth,
      tallestHeight,
      tallestWidth,
      hasTextEntryFocus: isTextEntryElement(document.activeElement),
    })

    recordTallestViewport()

    if (shouldHeal) {
      healViewport()
    }
  }

  recordTallestViewport()

  window.addEventListener('resize', recordTallestViewport)
  window.addEventListener('pageshow', handlePageShow)
})
