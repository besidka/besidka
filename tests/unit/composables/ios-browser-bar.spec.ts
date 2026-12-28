import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  canRepaintIosBar,
  repaintIosBar,
} from '../../../app/composables/ios-browser-bar'

const IOS_WEBKIT = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) '
  + 'AppleWebKit/605.1.15 (KHTML, like Gecko)'
const IOS_26 = `${IOS_WEBKIT} Version/26.5 Mobile/15E148 Safari/604.1`
const IOS_18 = `${IOS_WEBKIT} Version/18.6 Mobile/15E148 Safari/604.1`
const IOS_18_APP = `${IOS_WEBKIT} Mobile/15E148`
const MAC_26 = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) '
  + 'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.5 Safari/605.1.15'

function useUserAgent(userAgent: string) {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent)
}

describe('ios browser bar', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    document.body.innerHTML = ''
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('knows the versions that take the color of the page', () => {
    expect(canRepaintIosBar(IOS_26)).toBe(true)
    expect(canRepaintIosBar(IOS_18)).toBe(false)
    expect(canRepaintIosBar(IOS_18_APP)).toBe(false)
    expect(canRepaintIosBar(MAC_26)).toBe(false)
  })

  it('shows a strip in the new color at both edges for a moment', () => {
    useUserAgent(IOS_26)
    repaintIosBar('#082f47')

    const strips = [...document.body.children] as HTMLElement[]

    expect(strips.map(strip => strip.style.inset))
      .toEqual(['0 0 auto', 'auto 0 0'])

    for (const strip of strips) {
      expect(strip.style.position).toBe('fixed')
      expect(strip.style.height).toBe('12px')
      expect(strip.style.backgroundColor).toBe('#082f47')
      expect(strip.getAttribute('aria-hidden')).toBe('true')
    }

    vi.advanceTimersByTime(100)
    expect(document.body.childElementCount).toBe(0)
  })

  it('does nothing in other browsers', () => {
    useUserAgent(MAC_26)
    repaintIosBar('#082f47')

    expect(document.body.childElementCount).toBe(0)
  })
})
