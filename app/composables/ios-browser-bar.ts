const SAFARI_VERSION_PATTERN = /\bVersion\/(\d+)/
const FIRST_SAMPLING_VERSION = 26
const SAMPLED_HEIGHT = 12
const SAMPLED_FOR_MS = 100

/**
 * Since iOS 26 the bar at the top of Safari and of the installed app ignores
 * the `theme-color` meta. It takes the color of the page, but looks again only
 * when a fixed element at the top edge comes or goes.
 */
export function canRepaintIosBar(userAgent: string): boolean {
  const version = SAFARI_VERSION_PATTERN.exec(userAgent)?.[1]

  return isIosDevice(userAgent)
    && Number(version ?? 0) >= FIRST_SAMPLING_VERSION
}

/** A strip in the page color comes and goes, so nobody sees it. */
export function repaintIosBar(color: string): void {
  if (!canRepaintIosBar(navigator.userAgent)) {
    return
  }

  const strip = document.createElement('div')

  strip.setAttribute('aria-hidden', 'true')
  Object.assign(strip.style, {
    position: 'fixed',
    inset: '0 0 auto',
    height: `${SAMPLED_HEIGHT}px`,
    zIndex: '9999',
    pointerEvents: 'none',
    backgroundColor: color,
  })
  document.body.appendChild(strip)
  setTimeout(() => strip.remove(), SAMPLED_FOR_MS)
}
