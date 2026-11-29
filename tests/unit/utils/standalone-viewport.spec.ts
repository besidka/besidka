import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  VIEWPORT_HEAL_MIN_RESTORE_DELAY_MS,
  VIEWPORT_HEAL_MIN_SHORTFALL_PX,
  VIEWPORT_HEAL_RESTORE_TIMEOUT_MS,
  getViewportFitNudgeContent,
  isIosStandaloneWebApp,
  nudgeViewportFit,
  shouldHealStandaloneViewport,
} from '../../../app/utils/standalone-viewport'

const APP_VIEWPORT_CONTENT
  = 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no'

const MEASURED_STALE_INPUT = {
  persisted: true,
  innerHeight: 764,
  innerWidth: 440,
  tallestHeight: 894,
  tallestWidth: 440,
  hasTextEntryFocus: false,
}

describe('shouldHealStandaloneViewport', () => {
  const cases = [
    {
      name: 'heals the measured bfcache restore stuck at the chrome-time height',
      override: {},
      expected: true,
    },
    {
      name: 'heals at exactly the minimum shortfall',
      override: { innerHeight: 894 - VIEWPORT_HEAL_MIN_SHORTFALL_PX },
      expected: true,
    },
    {
      name: 'does nothing on a fresh load, where WebKit measures correctly',
      override: { persisted: false },
      expected: false,
    },
    {
      name: 'does nothing while a text field has focus, the keyboard shrinks it',
      override: { hasTextEntryFocus: true },
      expected: false,
    },
    {
      name: 'does nothing after a rotation, where the width differs',
      override: { innerWidth: 956 },
      expected: false,
    },
    {
      name: 'does nothing for a shortfall below the minimum',
      override: { innerHeight: 894 - VIEWPORT_HEAL_MIN_SHORTFALL_PX + 1 },
      expected: false,
    },
    {
      name: 'does nothing when the window is taller than the record',
      override: { innerHeight: 900 },
      expected: false,
    },
  ]

  it.each(cases)('$name', ({ override, expected }) => {
    const result = shouldHealStandaloneViewport({
      ...MEASURED_STALE_INPUT,
      ...override,
    })

    expect(result).toBe(expected)
  })
})

describe('isIosStandaloneWebApp', () => {
  let isDisplayModeStandalone: boolean

  function setNavigatorStandalone(value: boolean | undefined) {
    Object.defineProperty(navigator, 'standalone', {
      configurable: true,
      value,
    })
  }

  beforeEach(() => {
    isDisplayModeStandalone = true
    vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => {
      return {
        matches: isDisplayModeStandalone
          && query === '(display-mode: standalone)',
      } as MediaQueryList
    })
  })

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'standalone')
    vi.restoreAllMocks()
  })

  it('is true in the iOS installed web app, where both signals are set', () => {
    setNavigatorStandalone(true)

    expect(isIosStandaloneWebApp()).toBe(true)
  })

  it('is false for a desktop or Android install, which has no navigator.standalone', () => {
    setNavigatorStandalone(undefined)

    expect(isIosStandaloneWebApp()).toBe(false)
  })

  it('is false in an iOS Safari tab, where navigator.standalone is false', () => {
    setNavigatorStandalone(false)
    isDisplayModeStandalone = false

    expect(isIosStandaloneWebApp()).toBe(false)
  })

  it('is false when navigator.standalone is set but display-mode is not standalone', () => {
    setNavigatorStandalone(true)
    isDisplayModeStandalone = false

    expect(isIosStandaloneWebApp()).toBe(false)
  })
})

describe('getViewportFitNudgeContent', () => {
  it('appends viewport-fit=cover to the real app viewport content', () => {
    expect(getViewportFitNudgeContent(APP_VIEWPORT_CONTENT)).toBe(
      `${APP_VIEWPORT_CONTENT}, viewport-fit=cover`,
    )
  })

  it('switches cover to auto and keeps the rest byte-identical', () => {
    const content = 'width=device-width, viewport-fit=cover, initial-scale=1'

    expect(getViewportFitNudgeContent(content)).toBe(
      'width=device-width, viewport-fit=auto, initial-scale=1',
    )
  })

  it('switches auto to cover and keeps the rest byte-identical', () => {
    const content = 'width=device-width, initial-scale=1, viewport-fit=auto'

    expect(getViewportFitNudgeContent(content)).toBe(
      'width=device-width, initial-scale=1, viewport-fit=cover',
    )
  })

  it('switches any other value to cover', () => {
    expect(getViewportFitNudgeContent('viewport-fit=contain')).toBe(
      'viewport-fit=cover',
    )
  })
})

describe('nudgeViewportFit', () => {
  let meta: HTMLMetaElement
  let viewport: EventTarget

  beforeEach(() => {
    vi.useFakeTimers()
    meta = document.createElement('meta')
    meta.name = 'viewport'
    meta.content = APP_VIEWPORT_CONTENT
    viewport = new EventTarget()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  function nudge(target: EventTarget | null = viewport) {
    return nudgeViewportFit(meta, target as VisualViewport | null)
  }

  it('changes the content immediately so WebKit sees a real change', () => {
    nudge()

    expect(meta.content).toBe(`${APP_VIEWPORT_CONTENT}, viewport-fit=cover`)
  })

  it('restores the exact original after WebKit answers with a resize', async () => {
    const pending = nudge()

    vi.advanceTimersByTime(VIEWPORT_HEAL_MIN_RESTORE_DELAY_MS)
    viewport.dispatchEvent(new Event('resize'))
    await pending

    expect(meta.content).toBe(APP_VIEWPORT_CONTENT)
  })

  it('restores on the timeout when no resize arrives', async () => {
    const pending = nudge()

    vi.advanceTimersByTime(VIEWPORT_HEAL_RESTORE_TIMEOUT_MS - 1)

    expect(meta.content).not.toBe(APP_VIEWPORT_CONTENT)

    vi.advanceTimersByTime(1)
    await pending

    expect(meta.content).toBe(APP_VIEWPORT_CONTENT)
  })

  it('ignores a resize left over from the bfcache restore, which would undo the nudge before WebKit acts', async () => {
    const pending = nudge()

    vi.advanceTimersByTime(VIEWPORT_HEAL_MIN_RESTORE_DELAY_MS - 1)
    viewport.dispatchEvent(new Event('resize'))

    expect(meta.content).toBe(`${APP_VIEWPORT_CONTENT}, viewport-fit=cover`)

    vi.advanceTimersByTime(1)
    viewport.dispatchEvent(new Event('resize'))
    await pending

    expect(meta.content).toBe(APP_VIEWPORT_CONTENT)
  })

  it('still restores on the timeout when only early resizes arrive', async () => {
    const pending = nudge()

    viewport.dispatchEvent(new Event('resize'))
    vi.advanceTimersByTime(VIEWPORT_HEAL_RESTORE_TIMEOUT_MS)
    await pending

    expect(meta.content).toBe(APP_VIEWPORT_CONTENT)
  })

  it('restores only once and ignores a later resize and timer', async () => {
    const pending = nudge()

    vi.advanceTimersByTime(VIEWPORT_HEAL_MIN_RESTORE_DELAY_MS)
    viewport.dispatchEvent(new Event('resize'))
    await pending
    meta.content = 'changed-by-someone-else'
    viewport.dispatchEvent(new Event('resize'))
    vi.advanceTimersByTime(VIEWPORT_HEAL_RESTORE_TIMEOUT_MS)

    expect(meta.content).toBe('changed-by-someone-else')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('works without a visual viewport by using the timeout', async () => {
    const pending = nudge(null)

    expect(meta.content).not.toBe(APP_VIEWPORT_CONTENT)

    vi.advanceTimersByTime(VIEWPORT_HEAL_RESTORE_TIMEOUT_MS)
    await pending

    expect(meta.content).toBe(APP_VIEWPORT_CONTENT)
  })
})
