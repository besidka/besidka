import { effectScope, shallowRef } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  NEAR_VIEWPORT_ATTRIBUTE,
  useNearViewportRows,
} from '../../../app/composables/near-viewport-rows'

type IntersectionCallback = (entries: Array<{
  target: Element
  isIntersecting: boolean
}>) => void

const observers: Array<{
  callback: IntersectionCallback
  observed: Set<Element>
  options: IntersectionObserverInit | undefined
  disconnect: ReturnType<typeof vi.fn>
}> = []

function stubIntersectionObserver() {
  vi.stubGlobal('IntersectionObserver', class {
    observed = new Set<Element>()
    disconnect = vi.fn(() => {
      this.observed.clear()
    })

    constructor(
      callback: IntersectionCallback,
      options?: IntersectionObserverInit,
    ) {
      observers.push({
        callback,
        observed: this.observed,
        options,
        disconnect: this.disconnect,
      })
    }

    observe(element: Element) {
      this.observed.add(element)
    }
  })
}

const mutationCallbacks: Array<() => void> = []

function stubMutationObserver() {
  vi.stubGlobal('MutationObserver', class {
    callback: () => void

    constructor(callback: () => void) {
      this.callback = callback
    }

    observe() {
      mutationCallbacks.push(this.callback)
    }

    disconnect() {
      const index = mutationCallbacks.indexOf(this.callback)

      if (index >= 0) {
        mutationCallbacks.splice(index, 1)
      }
    }
  })
}

function stubHover(canHover: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => {
    return { matches: query === '(hover: none)' ? !canHover : false }
  })
}

function createList(count: number): HTMLElement {
  const list = document.createElement('div')

  for (let index = 0; index < count; index++) {
    const row = document.createElement('li')

    row.className = 'models-picker-row'
    list.append(row)
  }

  document.body.append(list)

  return list
}

describe('useNearViewportRows', () => {
  beforeEach(() => {
    observers.length = 0
    mutationCallbacks.length = 0
    stubIntersectionObserver()
    stubMutationObserver()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.innerHTML = ''
  })

  it('marks the rows the observer reports near the viewport', () => {
    stubHover(false)

    const list = createList(3)
    const scope = effectScope()

    scope.run(() => {
      useNearViewportRows(shallowRef(list), '.models-picker-row')
    })

    const [observer] = observers
    const rows = Array.from(list.children)

    expect(observer?.options?.root).toBe(list)
    expect(observer?.observed.size).toBe(3)

    observer?.callback([
      { target: rows[0]!, isIntersecting: true },
      { target: rows[2]!, isIntersecting: false },
    ])

    expect(rows[0]!.hasAttribute(NEAR_VIEWPORT_ATTRIBUTE)).toBe(true)
    expect(rows[2]!.hasAttribute(NEAR_VIEWPORT_ATTRIBUTE)).toBe(false)

    observer?.callback([{ target: rows[0]!, isIntersecting: false }])

    expect(rows[0]!.hasAttribute(NEAR_VIEWPORT_ATTRIBUTE)).toBe(false)

    scope.stop()
  })

  it('observes rows that are added later', () => {
    stubHover(false)

    const list = createList(1)
    const scope = effectScope()

    scope.run(() => {
      useNearViewportRows(shallowRef(list), '.models-picker-row')
    })

    const row = document.createElement('li')

    row.className = 'models-picker-row'
    list.append(row)

    const frames: FrameRequestCallback[] = []

    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      frames.push(callback)

      return frames.length
    })

    for (const callback of mutationCallbacks) {
      callback()
    }

    expect(observers[0]?.observed.has(row)).toBe(false)
    expect(frames).toHaveLength(1)

    for (const callback of frames) {
      callback(0)
    }

    for (const callback of mutationCallbacks) {
      callback()
    }

    expect(observers[0]?.observed.has(row)).toBe(true)
    expect(observers[0]?.observed.size).toBe(2)

    scope.stop()

    expect(observers[0]?.disconnect).toHaveBeenCalled()
    expect(mutationCallbacks).toHaveLength(0)
  })

  it('does nothing on devices that can hover', () => {
    stubHover(true)

    const scope = effectScope()

    scope.run(() => {
      useNearViewportRows(shallowRef(createList(2)), '.models-picker-row')
    })

    expect(observers).toHaveLength(0)

    scope.stop()
  })
})
