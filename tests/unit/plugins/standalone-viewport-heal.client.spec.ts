import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import plugin from '../../../app/plugins/standalone-viewport-heal.client'
import {
  VIEWPORT_HEAL_MIN_SHORTFALL_PX,
  VIEWPORT_HEAL_RESTORE_TIMEOUT_MS,
} from '../../../app/utils/standalone-viewport'

const VIEWPORT_CONTENT
  = 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no'
const TALL_HEIGHT = 894
const SHRUNK_HEIGHT = 764
const WIDTH = 440

describe('standalone-viewport-heal plugin', () => {
  let handlers: Record<string, (event: Event) => void>
  let meta: HTMLMetaElement
  let existingViewportMetas: Element[]
  let isDisplayModeStandalone: boolean

  function setWindowSize(width: number, height: number) {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: width,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: height,
    })
  }

  function setNavigatorStandalone(value: boolean | undefined) {
    Object.defineProperty(navigator, 'standalone', {
      configurable: true,
      value,
    })
  }

  function install() {
    const run = plugin as unknown as () => void

    run()
  }

  function firePageShow(persisted: boolean) {
    const event = new Event('pageshow') as PageTransitionEvent

    Object.defineProperty(event, 'persisted', { value: persisted })
    handlers.pageshow!(event)
  }

  beforeEach(() => {
    vi.useFakeTimers()
    handlers = {}
    isDisplayModeStandalone = true
    setNavigatorStandalone(true)
    existingViewportMetas = [
      ...document.querySelectorAll('meta[name="viewport"]'),
    ]
    existingViewportMetas.forEach((existing) => {
      existing.remove()
    })
    meta = document.createElement('meta')
    meta.name = 'viewport'
    meta.content = VIEWPORT_CONTENT
    document.head.appendChild(meta)
    setWindowSize(WIDTH, TALL_HEIGHT)

    vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => {
      return {
        matches: isDisplayModeStandalone && query === '(display-mode: standalone)',
      } as MediaQueryList
    })
    vi.spyOn(window, 'addEventListener').mockImplementation(
      (type: string, handler: unknown) => {
        handlers[type] = handler as (event: Event) => void
      },
    )
  })

  afterEach(() => {
    meta.remove()
    existingViewportMetas.forEach((existing) => {
      document.head.appendChild(existing)
    })
    document.body.innerHTML = ''
    Reflect.deleteProperty(navigator, 'standalone')
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('nudges the viewport when a bfcache restore comes back shorter', () => {
    install()
    setWindowSize(WIDTH, SHRUNK_HEIGHT)

    firePageShow(true)

    expect(meta.content).toBe(`${VIEWPORT_CONTENT}, viewport-fit=cover`)

    vi.advanceTimersByTime(VIEWPORT_HEAL_RESTORE_TIMEOUT_MS)

    expect(meta.content).toBe(VIEWPORT_CONTENT)
  })

  it('does not nudge twice while a nudge is still pending', async () => {
    install()
    setWindowSize(WIDTH, SHRUNK_HEIGHT)

    firePageShow(true)
    firePageShow(true)
    vi.advanceTimersByTime(VIEWPORT_HEAL_RESTORE_TIMEOUT_MS)
    await Promise.resolve()

    expect(meta.content).toBe(VIEWPORT_CONTENT)
  })

  it('does nothing outside the installed web app', () => {
    isDisplayModeStandalone = false
    setNavigatorStandalone(false)

    install()

    expect(handlers.pageshow).toBeUndefined()
    expect(meta.content).toBe(VIEWPORT_CONTENT)
  })

  it('does nothing in a desktop or Android install, which has no navigator.standalone', () => {
    setNavigatorStandalone(undefined)

    install()

    expect(handlers.pageshow).toBeUndefined()
    expect(meta.content).toBe(VIEWPORT_CONTENT)
  })

  it('does nothing when navigator.standalone is true but display-mode is a browser tab', () => {
    isDisplayModeStandalone = false

    install()

    expect(handlers.pageshow).toBeUndefined()
    expect(meta.content).toBe(VIEWPORT_CONTENT)
  })

  it('does not nudge for a shortfall of 79 px, just under the minimum', () => {
    install()
    setWindowSize(WIDTH, TALL_HEIGHT - VIEWPORT_HEAL_MIN_SHORTFALL_PX + 1)

    firePageShow(true)

    expect(meta.content).toBe(VIEWPORT_CONTENT)
  })

  it('nudges for a shortfall of exactly 80 px, the minimum', () => {
    install()
    setWindowSize(WIDTH, TALL_HEIGHT - VIEWPORT_HEAL_MIN_SHORTFALL_PX)

    firePageShow(true)

    expect(meta.content).toBe(`${VIEWPORT_CONTENT}, viewport-fit=cover`)
  })

  it('does not record the tallest height while a textarea is focused, so a keyboard-sized window never raises the record', () => {
    const textarea = document.createElement('textarea')

    document.body.appendChild(textarea)
    setWindowSize(WIDTH, SHRUNK_HEIGHT)
    install()
    textarea.focus()
    setWindowSize(WIDTH, TALL_HEIGHT)
    handlers.resize!(new Event('resize'))
    textarea.blur()
    setWindowSize(WIDTH, SHRUNK_HEIGHT)

    firePageShow(true)

    expect(meta.content).toBe(VIEWPORT_CONTENT)
  })

  it('does nothing when the page was not restored from bfcache', () => {
    install()
    setWindowSize(WIDTH, SHRUNK_HEIGHT)

    firePageShow(false)

    expect(meta.content).toBe(VIEWPORT_CONTENT)
  })

  it('does nothing while a textarea is focused', () => {
    const textarea = document.createElement('textarea')

    document.body.appendChild(textarea)
    install()
    textarea.focus()
    setWindowSize(WIDTH, SHRUNK_HEIGHT)

    firePageShow(true)

    expect(meta.content).toBe(VIEWPORT_CONTENT)
  })

  it('does nothing when a rotation reset the recorded tallest height', () => {
    install()
    setWindowSize(956, 440)
    handlers.resize!(new Event('resize'))
    setWindowSize(WIDTH, SHRUNK_HEIGHT)
    handlers.resize!(new Event('resize'))

    firePageShow(true)

    expect(meta.content).toBe(VIEWPORT_CONTENT)
  })
})
