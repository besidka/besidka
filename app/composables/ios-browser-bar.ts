const SAFARI_VERSION_PATTERN = /\bVersion\/(\d+)/
const FIRST_SAMPLING_VERSION = 26
const SAMPLED_HEIGHT = 12
const SAMPLED_FOR_MS = 100

/**
 * Since iOS 26 the bars of Safari and of the installed app ignore the
 * `theme-color` meta. They take the color of the page, but look again only when
 * a fixed element at the same edge comes or goes.
 */
export function canRepaintIosBar(userAgent: string): boolean {
  const version = SAFARI_VERSION_PATTERN.exec(userAgent)?.[1]

  return isIosDevice(userAgent)
    && Number(version ?? 0) >= FIRST_SAMPLING_VERSION
}

/**
 * A strip in the page color comes and goes at both edges, so nobody sees it.
 * With the top one alone, the toolbar at the bottom of Safari keeps the color
 * it had.
 */
export function repaintIosBar(color: string): void {
  if (!canRepaintIosBar(navigator.userAgent)) {
    return
  }

  const strips = ['0 0 auto', 'auto 0 0'].map(inset => createStrip(inset, color))

  for (const strip of strips) {
    document.body.appendChild(strip)
  }

  setTimeout(() => {
    for (const strip of strips) {
      strip.remove()
    }
  }, SAMPLED_FOR_MS)
}

function createStrip(inset: string, color: string): HTMLElement {
  const strip = document.createElement('div')

  strip.setAttribute('aria-hidden', 'true')
  Object.assign(strip.style, {
    position: 'fixed',
    inset,
    height: `${SAMPLED_HEIGHT}px`,
    zIndex: '9999',
    pointerEvents: 'none',
    backgroundColor: color,
  })

  return strip
}
