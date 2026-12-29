/**
 * The state of `UiNoticeBanner`, the row above a chat that tells one thing at a
 * time: a change of the legal texts first, then free models.
 */
export function useNoticeBannerVisibility() {
  return useState<boolean>('notice-banner:is-visible', () => false)
}

/**
 * Height in pixels of the banner while it shows, 0 otherwise. Toasts start
 * below it, so they never cover its text (BES-624).
 */
export function useNoticeBannerHeight() {
  return useState<number>('notice-banner:height', () => 0)
}

/**
 * The person closed a banner since the page loaded. The next one then waits
 * for the next page load, so it never takes the place of the closed one.
 */
export function useNoticeBannerClosed() {
  return useState<boolean>('notice-banner:is-closed', () => false)
}
