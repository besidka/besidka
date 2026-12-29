import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  computed,
  defineComponent,
  h,
  nextTick,
  reactive,
  ref,
  shallowRef,
  watch,
} from 'vue'
import { useChatScrollSpacer } from '../../../app/composables/chat-scroll-spacer'

type ChatSdk = Parameters<typeof useChatScrollSpacer>[0]['chatSdk']

const INPUT_HEIGHT_DEBOUNCE_MS = 150
const GROWN_INPUT_HEIGHT = 247
const KEYBOARD_INSET = 300
const WHEEL_AFTER_MOMENTUM_MS = 300

const keyboardInset = shallowRef<number>(0)
const windowScroll = shallowRef<number>(0)

mockNuxtImport('useVisualViewportInset', () => {
  return () => ({
    bottomInset: keyboardInset,
    viewportHeight: shallowRef<number>(800),
    windowScroll,
    isKeyboardOpen: computed<boolean>(() => keyboardInset.value >= 120),
    update: vi.fn(),
  })
})

function createSpacerHarness(lastMessageRole: 'user' | 'assistant') {
  const spacerHeightsAtScroll: string[] = []
  const scrollByOffsets: number[] = []
  const spacer: {
    reservePinnedSpace: ((behavior?: ScrollBehavior) => Promise<void>) | null
    element: HTMLElement | null
  } = { reservePinnedSpace: null, element: null }
  const chatSdk = {
    status: 'ready',
    messages: [{ id: 'message-1', role: lastMessageRole, parts: [] }],
  } as unknown as ChatSdk

  const Harness = defineComponent({
    setup() {
      const scrollContainerRef = ref<HTMLElement | null>(null)
      const messagesEndRef = ref<HTMLElement | null>(null)
      const messagesDomRefs = shallowRef<HTMLDivElement[] | null>([])
      const { spacerHeight, reservePinnedSpace } = useChatScrollSpacer({
        scrollContainerRef,
        messagesDomRefs,
        messagesEndRef,
        chatSdk,
      })

      spacer.reservePinnedSpace = reservePinnedSpace

      function recordScroll(element: Element | null) {
        if (!(element instanceof HTMLElement)) {
          return
        }

        scrollContainerRef.value = element
        element.scrollTo = vi.fn(() => {
          const spacer = element.lastElementChild as HTMLElement | null

          spacerHeightsAtScroll.push(spacer?.style.height ?? '')
        }) as HTMLElement['scrollTo']
        element.scrollBy = vi.fn((options: ScrollToOptions) => {
          scrollByOffsets.push(options.top ?? 0)
        }) as HTMLElement['scrollBy']
      }

      function recordSpacer(element: Element | null) {
        spacer.element = element instanceof HTMLElement ? element : null
      }

      return () => h('div', { ref: recordScroll }, [
        h('div', { ref: messagesEndRef }),
        h('div', {
          ref: recordSpacer,
          style: { height: `${spacerHeight.value}px` },
        }),
      ])
    },
  })

  return { Harness, spacerHeightsAtScroll, scrollByOffsets, spacer }
}

describe('useChatScrollSpacer chat-input:height', () => {
  beforeEach(() => {
    keyboardInset.value = 0
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('scrolls to the bottom only after the spacer renders the new input '
    + 'height', async () => {
    const { Harness, spacerHeightsAtScroll } = createSpacerHarness(
      'assistant',
    )

    await mountSuspended(Harness)

    await useNuxtApp().callHook('chat-input:height', GROWN_INPUT_HEIGHT)
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

    expect(spacerHeightsAtScroll).toEqual([`${GROWN_INPUT_HEIGHT}px`])
  })

  it('leaves the spacer and scroll alone when the last message is from '
    + 'the user', async () => {
    const { Harness, spacerHeightsAtScroll } = createSpacerHarness('user')

    await mountSuspended(Harness)

    await useNuxtApp().callHook('chat-input:height', GROWN_INPUT_HEIGHT)
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

    expect(spacerHeightsAtScroll).toEqual([])
  })

  it('adds the keyboard inset so the last message clears the lifted '
    + 'composer', async () => {
    const { Harness, spacerHeightsAtScroll } = createSpacerHarness(
      'assistant',
    )

    await mountSuspended(Harness)

    await useNuxtApp().callHook('chat-input:height', GROWN_INPUT_HEIGHT)
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

    keyboardInset.value = KEYBOARD_INSET
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

    expect(spacerHeightsAtScroll.at(-1))
      .toBe(`${GROWN_INPUT_HEIGHT + KEYBOARD_INSET}px`)

    keyboardInset.value = 0
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

    expect(spacerHeightsAtScroll.at(-1)).toBe(`${GROWN_INPUT_HEIGHT}px`)
  })

  it('ignores an inset below the keyboard threshold', async () => {
    const { Harness, spacerHeightsAtScroll } = createSpacerHarness(
      'assistant',
    )

    await mountSuspended(Harness)

    await useNuxtApp().callHook('chat-input:height', GROWN_INPUT_HEIGHT)
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

    keyboardInset.value = 60
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

    expect(spacerHeightsAtScroll).toEqual([`${GROWN_INPUT_HEIGHT}px`])
  })
})

const CONTAINER_HEIGHT = 700
const COMPOSER_HEIGHT = 200
const SHORT_TURN_SPACER = 600
const LONG_TURN_SPACER = COMPOSER_HEIGHT
const CONTENT_HEIGHT = 1000

/**
 * A scroll container that behaves like the one of WebKit: its height and its
 * page follow the rendered spacer and the hidden top, a scroll stops at the end
 * of the page, and a page that gets shorter does not pull `scrollTop` back.
 * `pinnedSpacer` sets how much free space the pinned turn leaves.
 */
async function mountKeyboardHarness(pinnedSpacer: number) {
  const chatSdk = {
    status: 'ready',
    messages: [{ id: 'message-1', role: 'user', parts: [] }],
  } as unknown as ChatSdk
  let container: HTMLElement | null = null
  let scrollTop = 0
  let spacerHeight = 0
  let reserve: (() => Promise<void>) | undefined

  function getPageEnd() {
    return CONTENT_HEIGHT + spacerHeight - CONTAINER_HEIGHT
      + windowScroll.value
  }

  function scrollTo(top: number) {
    scrollTop = Math.min(Math.max(top, 0), getPageEnd())
  }

  const Harness = defineComponent({
    setup() {
      const scrollContainerRef = ref<HTMLElement | null>(null)
      const messagesEndRef = ref<HTMLElement | null>(null)
      const anchorOffsetTop = CONTENT_HEIGHT + pinnedSpacer
        - CONTAINER_HEIGHT + 12
      const spacer = useChatScrollSpacer({
        scrollContainerRef,
        messagesDomRefs: shallowRef<HTMLDivElement[] | null>([]),
        messagesEndRef,
        chatSdk,
      })

      reserve = () => spacer.reservePinnedSpace('instant')

      function setContainer(element: Element | null) {
        if (!(element instanceof HTMLElement) || container === element) {
          return
        }

        Object.defineProperties(element, {
          clientHeight: {
            get: () => CONTAINER_HEIGHT - windowScroll.value,
          },
          scrollHeight: { get: () => CONTENT_HEIGHT + spacerHeight },
          scrollTop: { get: () => scrollTop },
        })
        element.scrollTo = ((options: ScrollToOptions) => {
          scrollTo(options.top ?? 0)
        }) as HTMLElement['scrollTo']
        element.scrollBy = ((options: ScrollToOptions) => {
          scrollTo(scrollTop + (options.top ?? 0))
        }) as HTMLElement['scrollBy']
        container = element
        scrollContainerRef.value = element
      }

      function setEnd(element: Element | null) {
        if (!(element instanceof HTMLElement)) {
          return
        }

        defineBox(element, { offsetTop: CONTENT_HEIGHT })
        element.scrollIntoView = () => scrollTo(getPageEnd())
        messagesEndRef.value = element
      }

      function setAnchor(element: Element | null) {
        if (element instanceof HTMLElement) {
          defineBox(element, { offsetTop: anchorOffsetTop })
        }
      }

      function setSpacer(element: Element | null) {
        if (element instanceof HTMLElement) {
          spacerHeight = Number.parseFloat(element.style.height)
        }
      }

      return () => h('div', { ref: setContainer }, [
        h('div', { ref: setAnchor, class: 'js-research-turn-anchor' }),
        h('div', { ref: setEnd }),
        h('div', {
          ref: setSpacer,
          style: { height: `${spacer.spacerHeight.value}px` },
        }),
      ])
    },
  })

  await mountSuspended(Harness)
  await useNuxtApp().callHook('chat-input:height', COMPOSER_HEIGHT)
  await reserve?.()
  await nextTick()

  return {
    getScrollTop: () => scrollTop,
    getSpaceAboveComposer: () => {
      return CONTAINER_HEIGHT - windowScroll.value - keyboardInset.value
        - COMPOSER_HEIGHT - (CONTENT_HEIGHT - scrollTop)
    },
    getDistanceFromEnd: () => getPageEnd() - scrollTop,
    scrollTo,
  }
}

describe.each([
  {
    name: 'the keyboard covers the page',
    open: (height: number = KEYBOARD_INSET) => {
      keyboardInset.value = height
    },
  },
  {
    name: 'iOS scrolls the window',
    open: (height: number = KEYBOARD_INSET) => {
      windowScroll.value = height
    },
  },
])('useChatScrollSpacer when $name', ({ open }) => {
  async function settle() {
    await nextTick()
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)
  }

  async function close() {
    keyboardInset.value = 0
    windowScroll.value = 0
    await settle()
  }

  beforeEach(() => {
    keyboardInset.value = 0
    windowScroll.value = 0
    vi.useFakeTimers()
  })

  afterEach(() => {
    keyboardInset.value = 0
    windowScroll.value = 0
    vi.useRealTimers()
  })

  it('keeps a short last turn where it is (BES-855)', async () => {
    const view = await mountKeyboardHarness(SHORT_TURN_SPACER)
    const scrollTop = view.getScrollTop()

    open()
    await settle()

    expect(view.getScrollTop()).toBe(scrollTop)
    expect(view.getSpaceAboveComposer()).toBeGreaterThanOrEqual(0)
    expect(view.getDistanceFromEnd()).toBe(0)

    await close()

    expect(view.getScrollTop()).toBe(scrollTop)
    expect(view.getDistanceFromEnd()).toBe(0)
  })

  it('keeps the end of a long turn above the composer', async () => {
    const view = await mountKeyboardHarness(LONG_TURN_SPACER)
    const scrollTop = view.getScrollTop()
    const space = view.getSpaceAboveComposer()

    open()
    await settle()

    expect(view.getScrollTop()).toBe(scrollTop + KEYBOARD_INSET)
    expect(view.getSpaceAboveComposer()).toBe(space)
    expect(view.getDistanceFromEnd()).toBe(0)

    await close()

    expect(view.getScrollTop()).toBe(scrollTop)
  })

  it('scrolls only what the composer would cover', async () => {
    const view = await mountKeyboardHarness(COMPOSER_HEIGHT + 100)
    const scrollTop = view.getScrollTop()

    open()
    await settle()

    expect(view.getScrollTop()).toBe(scrollTop + KEYBOARD_INSET - 88)
    expect(view.getSpaceAboveComposer()).toBe(12)
    expect(view.getDistanceFromEnd()).toBe(0)
  })

  it('returns a reader in the middle of the chat to the same place',
    async () => {
      const view = await mountKeyboardHarness(LONG_TURN_SPACER)

      view.scrollTo(50)
      open()
      await settle()

      expect(view.getScrollTop()).toBe(50 + KEYBOARD_INSET)

      await close()

      expect(view.getScrollTop()).toBe(50)
    })

  it('leaves a reader who scrolled with the keyboard open', async () => {
    const view = await mountKeyboardHarness(LONG_TURN_SPACER)

    view.scrollTo(50)
    open()
    await settle()
    view.scrollTo(120)
    await close()

    expect(view.getScrollTop()).toBe(120)
  })

  it('does not take a reader back when the keyboard grows after a scroll',
    async () => {
      const view = await mountKeyboardHarness(LONG_TURN_SPACER)

      open()
      await settle()
      view.scrollTo(120)
      open(KEYBOARD_INSET + 40)
      await settle()

      expect(view.getScrollTop()).toBe(160)

      await close()

      expect(view.getScrollTop()).toBe(120)
    })

  it.each([
    { name: 'long', spacer: LONG_TURN_SPACER },
    { name: 'medium', spacer: COMPOSER_HEIGHT + 100 },
    { name: 'short', spacer: SHORT_TURN_SPACER },
  ])('follows a keyboard that grows and gets shorter under a $name turn',
    async ({ spacer }) => {
      const view = await mountKeyboardHarness(spacer)
      const closedScrollTop = view.getScrollTop()

      open()
      await settle()

      const openScrollTop = view.getScrollTop()

      open(KEYBOARD_INSET + 40)
      await settle()

      expect(view.getDistanceFromEnd()).toBe(0)
      expect(view.getSpaceAboveComposer()).toBeGreaterThanOrEqual(0)

      open()
      await settle()

      expect(view.getScrollTop()).toBe(openScrollTop)
      expect(view.getDistanceFromEnd()).toBe(0)

      await close()

      expect(view.getScrollTop()).toBe(closedScrollTop)
      expect(view.getDistanceFromEnd()).toBe(0)
    })

  it('goes on to the end after a tap on the collapsed composer',
    async () => {
      const view = await mountKeyboardHarness(LONG_TURN_SPACER)

      view.scrollTo(50)
      await useNuxtApp().callHook('chat:scroll-to-bottom')
      view.scrollTo(80)
      open()
      await settle()

      expect(view.getDistanceFromEnd()).toBe(0)

      await close()

      expect(view.getDistanceFromEnd()).toBe(0)
    })

  it('follows the end when a draft grows the composer', async () => {
    const view = await mountKeyboardHarness(
      COMPOSER_HEIGHT + KEYBOARD_INSET + 12,
    )

    open()
    await settle()

    const scrollTop = view.getScrollTop()

    await useNuxtApp().callHook(
      'chat-input:height',
      COMPOSER_HEIGHT + 40,
      { isDraftTyped: true },
    )
    await settle()

    expect(view.getScrollTop()).toBe(scrollTop + 40)
    expect(view.getDistanceFromEnd()).toBe(0)

    await useNuxtApp().callHook(
      'chat-input:height',
      COMPOSER_HEIGHT,
      { isDraftTyped: true },
    )
    await settle()

    expect(view.getScrollTop()).toBe(scrollTop)
    expect(view.getDistanceFromEnd()).toBe(0)
  })
})

function defineBox(
  element: HTMLElement,
  box: {
    offsetTop?: number
    offsetHeight?: number
    clientHeight?: number
    scrollHeight?: number
  },
) {
  for (const [key, value] of Object.entries(box)) {
    Object.defineProperty(element, key, { configurable: true, value })
  }
}

/**
 * A paused reply: the last user message, the reply under it with the
 * approval bubble at its end, and an 800px scroll container.
 */
function createContinuationHarness(
  initialEndOffsetTop: number = 1100,
  bubbleBottom: number = 1000,
) {
  const scrollTos: ScrollToOptions[] = []
  const scrollBys: ScrollToOptions[] = []
  const tick = shallowRef<number>(0)
  const spacerHeights: number[] = []
  const layout: {
    endOffsetTop: number
    container: HTMLElement | null
    end: HTMLElement | null
  } = { endOffsetTop: initialEndOffsetTop, container: null, end: null }
  const chatSdk = reactive({
    status: 'ready',
    messages: [
      { id: 'user-1', role: 'user', parts: [] },
      { id: 'assistant-1', role: 'assistant', parts: [] },
    ],
  }) as unknown as ChatSdk & { status: string }

  const Harness = defineComponent({
    setup() {
      const scrollContainerRef = ref<HTMLElement | null>(null)
      const messagesEndRef = ref<HTMLElement | null>(null)
      const messagesDomRefs = shallowRef<HTMLDivElement[] | null>([])
      const messageElements: Partial<
        Record<'user' | 'assistant', HTMLDivElement>
      > = {}
      const { spacerHeight } = useChatScrollSpacer({
        scrollContainerRef,
        messagesDomRefs,
        messagesEndRef,
        chatSdk,
      })

      watch(spacerHeight, (height) => {
        spacerHeights.push(height)
      })

      function setContainer(element: Element | null) {
        if (!(element instanceof HTMLElement)) {
          return
        }

        defineBox(element, { clientHeight: 800, scrollHeight: 2000 })
        element.getBoundingClientRect = () => ({ top: 0 }) as DOMRect
        element.scrollTo = vi.fn((options: ScrollToOptions) => {
          scrollTos.push(options)
        }) as HTMLElement['scrollTo']
        element.scrollBy = vi.fn((options: ScrollToOptions) => {
          scrollBys.push(options)
        }) as HTMLElement['scrollBy']
        scrollContainerRef.value = element
        layout.container = element
      }

      function setMessage(
        role: 'user' | 'assistant',
        element: Element | null,
      ) {
        if (
          !(element instanceof HTMLDivElement)
          || messageElements[role] === element
        ) {
          return
        }

        defineBox(element, role === 'user'
          ? { offsetTop: 100, offsetHeight: 60 }
          : { offsetTop: 172, offsetHeight: 900 })

        messageElements[role] = element

        if (messageElements.user && messageElements.assistant) {
          messagesDomRefs.value = [
            messageElements.user,
            messageElements.assistant,
          ]
        }
      }

      function setBubble(element: Element | null) {
        if (element instanceof HTMLElement) {
          element.getBoundingClientRect = () => {
            return { top: 700, bottom: bubbleBottom } as DOMRect
          }
        }
      }

      function setEnd(element: Element | null) {
        if (element instanceof HTMLElement) {
          defineBox(element, { offsetTop: layout.endOffsetTop })
          messagesEndRef.value = element
          layout.end = element
        }
      }

      return () => h('div', { 'ref': setContainer, 'data-tick': tick.value }, [
        h('div', {
          'ref': (element: Element | null) => setMessage('user', element),
          'data-role': 'user',
          'data-message-id': 'user-1',
        }),
        h('div', {
          'ref': (element: Element | null) => setMessage('assistant', element),
          'data-role': 'assistant',
          'data-message-id': 'assistant-1',
        }, [
          h('div', { class: 'js-tool-approval-message' }, [
            h('section', {
              ref: setBubble,
              class: 'js-tool-approval-bubble',
            }),
          ]),
        ]),
        h('div', { ref: setEnd }),
      ])
    },
  })

  function moveMessagesEnd(offsetTop: number) {
    layout.endOffsetTop = offsetTop

    if (layout.end) {
      defineBox(layout.end, { offsetTop })
    }
  }

  return {
    Harness,
    chatSdk,
    scrollTos,
    scrollBys,
    tick,
    spacerHeights,
    layout,
    moveMessagesEnd,
  }
}

const resizeObservations: Array<{ target: Element, notify: () => void }> = []

async function notifyContentResize() {
  resizeObservations.at(-1)?.notify()
  await nextTick()
  await nextTick()
}

function dispatchWheelAt(target: HTMLElement, timeStamp: number) {
  const event = new Event('wheel')

  Object.defineProperty(event, 'timeStamp', { value: timeStamp })
  target.dispatchEvent(event)
}

const BUBBLE_MARGIN_TOP = 12
const REPLY_WRAPPER_TOP = 172

function placeApprovalBubble(
  layout: ReturnType<typeof createContinuationHarness>['layout'],
  bubbleMessageTop: number,
) {
  const replyWrapper = layout.container!.querySelector<HTMLElement>(
    '[data-role="assistant"]',
  )!
  const bubbleMessage = layout.container!.querySelector<HTMLElement>(
    '.js-tool-approval-message',
  )!
  const readComputedStyle = window.getComputedStyle.bind(window)

  vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => {
    if (element === bubbleMessage) {
      return { marginTop: `${BUBBLE_MARGIN_TOP}px` } as CSSStyleDeclaration
    }

    return readComputedStyle(element)
  })
  replyWrapper.getBoundingClientRect = () => {
    return { top: REPLY_WRAPPER_TOP } as DOMRect
  }
  bubbleMessage.getBoundingClientRect = () => {
    return { top: bubbleMessageTop } as DOMRect
  }
  layout.end!.getBoundingClientRect = () => {
    return { top: layout.endOffsetTop } as DOMRect
  }
}

function removeApprovalBubble(
  layout: ReturnType<typeof createContinuationHarness>['layout'],
) {
  layout.container!.querySelector('.js-tool-approval-message')?.remove()
}

describe('useChatScrollSpacer continuations and approval pauses', () => {
  beforeEach(() => {
    keyboardInset.value = 0
    resizeObservations.length = 0
    vi.useFakeTimers()
    vi.stubGlobal('ResizeObserver', class {
      private readonly callback: ResizeObserverCallback
      private readonly observations: typeof resizeObservations = []

      constructor(callback: ResizeObserverCallback) {
        this.callback = callback
      }

      observe(target: Element) {
        const observation = {
          target,
          notify: () => {
            this.callback([], this as unknown as ResizeObserver)
          },
        }

        this.observations.push(observation)
        resizeObservations.push(observation)
      }

      unobserve() {}

      disconnect() {
        for (const observation of this.observations) {
          resizeObservations.splice(resizeObservations.indexOf(observation), 1)
        }

        this.observations.length = 0
      }
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('keeps the continuation pin when the approval bubble leaves and the '
    + 'reply under the user message gets shorter', async () => {
    const {
      Harness,
      chatSdk,
      scrollTos,
      spacerHeights,
      moveMessagesEnd,
    } = createContinuationHarness(400)

    await mountSuspended(Harness)
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

    chatSdk.status = 'submitted'
    await useNuxtApp().callHook('chat:continue')
    await nextTick()

    expect(spacerHeights.at(-1)).toBe(488)

    scrollTos.length = 0
    moveMessagesEnd(250)
    await notifyContentResize()

    expect(spacerHeights.at(-1)).toBe(638)
    expect(scrollTos).toEqual([{ top: 88, behavior: 'instant' }])
  })

  it('grows the spacer but leaves the scroll position after the user '
    + 'scrolled during the continuation', async () => {
    const {
      Harness,
      chatSdk,
      scrollTos,
      spacerHeights,
      layout,
      moveMessagesEnd,
    } = createContinuationHarness(400)

    await mountSuspended(Harness)
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

    chatSdk.status = 'submitted'
    await useNuxtApp().callHook('chat:continue')
    await nextTick()
    dispatchWheelAt(
      layout.container!,
      performance.now() + WHEEL_AFTER_MOMENTUM_MS,
    )
    scrollTos.length = 0
    moveMessagesEnd(250)
    await notifyContentResize()

    expect(spacerHeights.at(-1)).toBe(638)
    expect(scrollTos).toEqual([])
  })

  it('observes the messages container, the parent of the messages end '
    + 'element', async () => {
    const { Harness, layout } = createContinuationHarness(400)

    await mountSuspended(Harness)

    expect(layout.end?.parentElement).toBe(layout.container)
    expect(resizeObservations.map(observation => observation.target))
      .toContain(layout.end?.parentElement)
  })

  it('keeps the pin on a wheel event inside the momentum window after the '
    + 'pin', async () => {
    const { Harness, chatSdk, scrollTos, layout, moveMessagesEnd } = (
      createContinuationHarness(400)
    )

    await mountSuspended(Harness)
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

    chatSdk.status = 'submitted'
    await useNuxtApp().callHook('chat:continue')
    await nextTick()
    dispatchWheelAt(layout.container!, performance.now())
    scrollTos.length = 0
    moveMessagesEnd(250)
    await notifyContentResize()

    expect(scrollTos).toEqual([{ top: 88, behavior: 'instant' }])
  })

  it('releases the pin on a wheel event after the momentum window',
    async () => {
      const { Harness, chatSdk, scrollTos, layout, moveMessagesEnd } = (
        createContinuationHarness(400)
      )

      await mountSuspended(Harness)
      await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

      chatSdk.status = 'submitted'
      await useNuxtApp().callHook('chat:continue')
      await nextTick()
      dispatchWheelAt(
        layout.container!,
        performance.now() + WHEEL_AFTER_MOMENTUM_MS,
      )
      scrollTos.length = 0
      moveMessagesEnd(250)
      await notifyContentResize()

      expect(scrollTos).toEqual([])
    })

  it.each([
    'PageUp',
    'PageDown',
    'Home',
    'End',
    'ArrowUp',
    'ArrowDown',
    ' ',
  ])('releases the pin on the %j key', async (key) => {
    const { Harness, chatSdk, scrollTos, moveMessagesEnd } = (
      createContinuationHarness(400)
    )

    await mountSuspended(Harness)
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

    chatSdk.status = 'submitted'
    await useNuxtApp().callHook('chat:continue')
    await nextTick()
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    scrollTos.length = 0
    moveMessagesEnd(250)
    await notifyContentResize()

    expect(scrollTos).toEqual([])
  })

  it('keeps the pin on a letter key and on a scroll key typed in a text '
    + 'field', async () => {
    const { Harness, chatSdk, scrollTos, moveMessagesEnd } = (
      createContinuationHarness(400)
    )
    const textarea = document.createElement('textarea')

    document.body.append(textarea)
    await mountSuspended(Harness)
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

    chatSdk.status = 'submitted'
    await useNuxtApp().callHook('chat:continue')
    await nextTick()
    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'a',
      bubbles: true,
    }))
    textarea.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'ArrowDown',
      bubbles: true,
    }))
    textarea.remove()
    scrollTos.length = 0
    moveMessagesEnd(250)
    await notifyContentResize()

    expect(scrollTos).toEqual([{ top: 88, behavior: 'instant' }])
  })

  it('releases the pin on a pointer press on the scroll container itself, '
    + 'the scrollbar', async () => {
    const { Harness, chatSdk, scrollTos, layout, moveMessagesEnd } = (
      createContinuationHarness(400)
    )

    await mountSuspended(Harness)
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

    chatSdk.status = 'submitted'
    await useNuxtApp().callHook('chat:continue')
    await nextTick()
    layout.container!.dispatchEvent(new Event('pointerdown', {
      bubbles: true,
    }))
    scrollTos.length = 0
    moveMessagesEnd(250)
    await notifyContentResize()

    expect(scrollTos).toEqual([])
  })

  it('keeps the pin on a pointer press on the content in the container',
    async () => {
      const { Harness, chatSdk, scrollTos, layout, moveMessagesEnd } = (
        createContinuationHarness(400)
      )

      await mountSuspended(Harness)
      await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

      chatSdk.status = 'submitted'
      await useNuxtApp().callHook('chat:continue')
      await nextTick()
      layout.end!.dispatchEvent(new Event('pointerdown', { bubbles: true }))
      scrollTos.length = 0
      moveMessagesEnd(250)
      await notifyContentResize()

      expect(scrollTos).toEqual([{ top: 88, behavior: 'instant' }])
    })

  it.each(['ready', 'error'])('drops the stored pin when the chat status '
    + 'becomes %s', async (status) => {
    const { Harness, chatSdk, scrollTos, spacerHeights, moveMessagesEnd } = (
      createContinuationHarness(400)
    )

    await mountSuspended(Harness)
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

    chatSdk.status = 'submitted'
    await useNuxtApp().callHook('chat:continue')
    await nextTick()

    chatSdk.status = status
    await nextTick()

    const spacerCount = spacerHeights.length

    scrollTos.length = 0
    moveMessagesEnd(250)
    await notifyContentResize()

    expect(spacerHeights).toHaveLength(spacerCount)
    expect(scrollTos).toEqual([])
  })

  it('lets go of the pin when the user scrolls to the bottom during the '
    + 'continuation', async () => {
    const {
      Harness,
      chatSdk,
      scrollTos,
      spacerHeights,
      moveMessagesEnd,
    } = createContinuationHarness(400)

    await mountSuspended(Harness)
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

    chatSdk.status = 'submitted'
    await useNuxtApp().callHook('chat:continue')
    await nextTick()
    await useNuxtApp().callHook('chat:scroll-to-bottom')
    await nextTick()

    const spacerCount = spacerHeights.length

    scrollTos.length = 0
    moveMessagesEnd(250)
    await notifyContentResize()

    expect(spacerHeights).toHaveLength(spacerCount)
    expect(scrollTos).toEqual([])
  })

  it('does not touch the spacer on a content resize outside a '
    + 'continuation', async () => {
    const { Harness, scrollTos, spacerHeights, moveMessagesEnd } = (
      createContinuationHarness(400)
    )

    await mountSuspended(Harness)
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

    const spacerCount = spacerHeights.length

    scrollTos.length = 0
    moveMessagesEnd(250)
    await notifyContentResize()

    expect(spacerHeights).toHaveLength(spacerCount)
    expect(scrollTos).toEqual([])
  })

  it('stops following content resizes once the finished reply is placed',
    async () => {
      const {
        Harness,
        chatSdk,
        scrollTos,
        spacerHeights,
        tick,
        moveMessagesEnd,
      } = createContinuationHarness(400)

      await mountSuspended(Harness)
      await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

      chatSdk.status = 'submitted'
      await useNuxtApp().callHook('chat:continue')
      await nextTick()

      chatSdk.status = 'ready'
      tick.value += 1
      await nextTick()
      await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)
      await nextTick()

      const spacerCount = spacerHeights.length

      scrollTos.length = 0
      moveMessagesEnd(250)
      await notifyContentResize()

      expect(spacerHeights).toHaveLength(spacerCount)
      expect(scrollTos).toEqual([])
    })

  it('pins the last user message when a reply continues, then places and '
    + 'reveals the paused reply like a finished send', async () => {
    const {
      Harness,
      chatSdk,
      scrollTos,
      scrollBys,
      tick,
      spacerHeights,
    } = createContinuationHarness()

    await mountSuspended(Harness)
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)
    scrollTos.length = 0
    scrollBys.length = 0

    chatSdk.status = 'submitted'
    await useNuxtApp().callHook('chat:continue')
    await nextTick()

    expect(scrollTos).toEqual([{ top: 88, behavior: 'smooth' }])
    expect(spacerHeights.at(-1)).toBe(12)

    chatSdk.status = 'ready'
    tick.value += 1
    await nextTick()
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)
    await nextTick()

    expect(scrollTos.slice(-2)).toEqual([
      { top: 88, behavior: 'instant' },
      { top: 212, behavior: 'smooth' },
    ])
    expect(scrollBys).toEqual([])
  })

  it('reveals an approval bubble taller than the viewport, such as a Drive '
    + 'file card with its content region, down to the bubble top and no '
    + 'further', async () => {
    const { Harness, chatSdk, scrollTos, tick } = createContinuationHarness(
      1100,
      1500,
    )

    await mountSuspended(Harness)
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

    chatSdk.status = 'submitted'
    await useNuxtApp().callHook('chat:continue')
    await nextTick()

    chatSdk.status = 'ready'
    tick.value += 1
    await nextTick()
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)
    await nextTick()

    expect(scrollTos.at(-1)).toEqual({ top: 688, behavior: 'smooth' })
  })

  it('does not place a finished reply again without a continuation',
    async () => {
      const { Harness, chatSdk, scrollTos, tick } = createContinuationHarness()

      await mountSuspended(Harness)
      await useNuxtApp().callHook('chat:continue')
      chatSdk.status = 'ready'
      tick.value += 1
      await nextTick()
      await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

      const scrollCount = scrollTos.length

      tick.value += 1
      await nextTick()
      await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

      expect(scrollTos).toHaveLength(scrollCount)
    })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('sizes the pin spacer as if the approval bubble had already left',
    async () => {
      const { Harness, chatSdk, spacerHeights, layout } = (
        createContinuationHarness(1100)
      )

      await mountSuspended(Harness)
      await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)
      placeApprovalBubble(layout, 700)

      chatSdk.status = 'submitted'
      await useNuxtApp().callHook('chat:continue')
      await nextTick()

      expect(spacerHeights.at(-1)).toBe(200)
    })

  it('keeps the spacer and the scroll position when the bubble leaves, '
    + 'through a slow gap and when the text finally arrives', async () => {
    const {
      Harness,
      chatSdk,
      scrollTos,
      spacerHeights,
      layout,
      moveMessagesEnd,
    } = createContinuationHarness(1100)

    await mountSuspended(Harness)
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)
    placeApprovalBubble(layout, 700)

    chatSdk.status = 'submitted'
    await useNuxtApp().callHook('chat:continue')
    await nextTick()

    const pinnedSpacer = spacerHeights.at(-1)
    const spacerCount = spacerHeights.length

    scrollTos.length = 0
    removeApprovalBubble(layout)
    moveMessagesEnd(1100 - 300 - BUBBLE_MARGIN_TOP)
    await notifyContentResize()

    expect(spacerHeights.at(-1)).toBe(pinnedSpacer)
    expect(spacerHeights).toHaveLength(spacerCount)
    expect(scrollTos).toEqual([])

    for (let second = 0; second < 3; second += 1) {
      await vi.advanceTimersByTimeAsync(1000)
      await notifyContentResize()
    }

    expect(spacerHeights).toHaveLength(spacerCount)
    expect(scrollTos).toEqual([])

    moveMessagesEnd(1100 - 300 - BUBBLE_MARGIN_TOP + 240)
    await notifyContentResize()

    expect(spacerHeights).toHaveLength(spacerCount)
    expect(scrollTos).toEqual([])
  })

  it('still returns to the pin when the content ends up above what the '
    + 'pre-sized spacer covers', async () => {
    const {
      Harness,
      chatSdk,
      scrollTos,
      spacerHeights,
      layout,
      moveMessagesEnd,
    } = createContinuationHarness(1100)

    await mountSuspended(Harness)
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)
    placeApprovalBubble(layout, 700)

    chatSdk.status = 'submitted'
    await useNuxtApp().callHook('chat:continue')
    await nextTick()

    scrollTos.length = 0
    removeApprovalBubble(layout)
    moveMessagesEnd(100)
    await notifyContentResize()

    expect(spacerHeights.at(-1)).toBe(788)
    expect(scrollTos).toEqual([{ top: 88, behavior: 'instant' }])
  })

  it('measures the bubble message, not the reply wrapper it sits in',
    async () => {
      const { Harness, chatSdk, spacerHeights, layout } = (
        createContinuationHarness(1100)
      )

      await mountSuspended(Harness)
      await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)
      placeApprovalBubble(layout, 700)

      chatSdk.status = 'submitted'
      await useNuxtApp().callHook('chat:continue')
      await nextTick()

      expect(spacerHeights.at(-1)).not.toBe(728)
      expect(spacerHeights.at(-1)).toBe(200)
    })

  it('moves to the pin in one instant frame when the bubble is about to '
    + 'leave and the view is away from the pin', async () => {
    const { Harness, chatSdk, scrollTos, layout } = (
      createContinuationHarness(1100)
    )

    await mountSuspended(Harness)
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)
    placeApprovalBubble(layout, 700)
    layout.container!.scrollTop = 300
    scrollTos.length = 0

    chatSdk.status = 'submitted'
    await useNuxtApp().callHook('chat:continue')
    await nextTick()

    expect(scrollTos).toEqual([{ top: 88, behavior: 'instant' }])
  })

  it('keeps the smooth pin when the view is already at the pin target',
    async () => {
      const { Harness, chatSdk, scrollTos, layout } = (
        createContinuationHarness(1100)
      )

      await mountSuspended(Harness)
      await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)
      placeApprovalBubble(layout, 700)
      layout.container!.scrollTop = 89
      scrollTos.length = 0

      chatSdk.status = 'submitted'
      await useNuxtApp().callHook('chat:continue')
      await nextTick()

      expect(scrollTos).toEqual([{ top: 89, behavior: 'smooth' }])
    })

  it('keeps the smooth pin when no approval bubble is about to leave',
    async () => {
      const { Harness, chatSdk, scrollTos, layout } = (
        createContinuationHarness(1100)
      )

      await mountSuspended(Harness)
      await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)
      removeApprovalBubble(layout)
      layout.container!.scrollTop = 300
      scrollTos.length = 0

      chatSdk.status = 'submitted'
      await useNuxtApp().callHook('chat:continue')
      await nextTick()

      expect(scrollTos).toEqual([{ top: 88, behavior: 'smooth' }])
    })

  async function startContinuationWithTallUserMessage(
    harness: ReturnType<typeof createContinuationHarness>,
  ) {
    const { Harness, chatSdk, layout } = harness

    await mountSuspended(Harness)
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)
    defineBox(
      layout.container!.querySelector<HTMLElement>('[data-role="user"]')!,
      { offsetHeight: 300 },
    )

    chatSdk.status = 'submitted'
    await useNuxtApp().callHook('chat:continue')
    await nextTick()
  }

  async function finishContinuation(
    harness: ReturnType<typeof createContinuationHarness>,
  ) {
    const { chatSdk, tick } = harness

    chatSdk.status = 'ready'
    tick.value += 1
    await nextTick()
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)
    await nextTick()
  }

  function lastInstantScrollTop(scrollTos: ScrollToOptions[]) {
    return scrollTos.filter((options) => {
      return options.behavior === 'instant'
    }).at(-1)
  }

  it('keeps the pin target when the finished reply is placed and the user '
    + 'did not scroll', async () => {
    const harness = createContinuationHarness(400)

    await startContinuationWithTallUserMessage(harness)

    expect(harness.scrollTos.at(-1)).toEqual({ top: 304, behavior: 'smooth' })

    await finishContinuation(harness)

    expect(lastInstantScrollTop(harness.scrollTos))
      .toEqual({ top: 304, behavior: 'instant' })
  })

  async function growUserMessageDuringContinuation(
    harness: ReturnType<typeof createContinuationHarness>,
  ) {
    const { Harness, chatSdk, layout, scrollTos } = harness

    await mountSuspended(Harness)
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)
    chatSdk.status = 'submitted'
    await useNuxtApp().callHook('chat:continue')
    await nextTick()

    expect(scrollTos.at(-1)).toEqual({ top: 88, behavior: 'smooth' })

    scrollTos.length = 0
    defineBox(
      layout.container!.querySelector<HTMLElement>('[data-role="user"]')!,
      { offsetHeight: 300 },
    )
  }

  it('moves the pin when the text of the user message renders after the '
    + 'approval was answered', async () => {
    const harness = createContinuationHarness(400)

    await growUserMessageDuringContinuation(harness)
    harness.moveMessagesEnd(640)
    await notifyContentResize()

    expect(harness.scrollTos).toEqual([{ top: 304, behavior: 'instant' }])
    expect(harness.spacerHeights.at(-1)).toBe(488)

    await finishContinuation(harness)

    expect(lastInstantScrollTop(harness.scrollTos))
      .toEqual({ top: 304, behavior: 'instant' })
  })

  it('keeps the distance of a settled view when the pin moves with the user '
    + 'message', async () => {
    const harness = createContinuationHarness(400)
    const { Harness, chatSdk, layout, scrollTos } = harness

    await mountSuspended(Harness)
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)
    layout.container!.scrollTop = 100
    chatSdk.status = 'submitted'
    await useNuxtApp().callHook('chat:continue')
    await nextTick()
    scrollTos.length = 0
    defineBox(
      layout.container!.querySelector<HTMLElement>('[data-role="user"]')!,
      { offsetHeight: 300 },
    )
    harness.moveMessagesEnd(640)
    await notifyContentResize()

    expect(scrollTos).toEqual([{ top: 316, behavior: 'instant' }])
  })

  it('leaves the view alone when the text of the user message renders after '
    + 'the user took over the scroll', async () => {
    const harness = createContinuationHarness(400)

    await growUserMessageDuringContinuation(harness)
    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'End',
      bubbles: true,
    }))
    await notifyContentResize()

    expect(harness.scrollTos).toEqual([])
  })

  it('leaves the pin alone when the user message grows because the reader '
    + 'opened a box in it', async () => {
    const harness = createContinuationHarness(400)

    await growUserMessageDuringContinuation(harness)
    harness.layout.container!.querySelector('[data-role="user"]')!
      .dispatchEvent(new Event('pointerdown', { bubbles: true }))
    harness.moveMessagesEnd(640)
    await notifyContentResize()

    expect(harness.scrollTos).toEqual([])
  })

  it('moves the pin when the text of the user message renders between the '
    + 'end of the reply and its placement', async () => {
    const harness = createContinuationHarness(400)

    await growUserMessageDuringContinuation(harness)
    await finishContinuation(harness)

    expect(lastInstantScrollTop(harness.scrollTos))
      .toEqual({ top: 304, behavior: 'instant' })
  })

  it('leaves the view where the reader put it when a continued reply ends',
    async () => {
      const harness = createContinuationHarness(400)

      await startContinuationWithTallUserMessage(harness)
      window.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'End',
        bubbles: true,
      }))
      harness.scrollTos.length = 0
      await finishContinuation(harness)

      expect(harness.scrollTos).toEqual([])
    })

  it('does not keep a stale pin for the next reply after an error',
    async () => {
      const harness = createContinuationHarness(400)

      await startContinuationWithTallUserMessage(harness)
      harness.chatSdk.status = 'error'
      await nextTick()
      harness.scrollTos.length = 0
      await finishContinuation(harness)

      expect(lastInstantScrollTop(harness.scrollTos))
        .toEqual({ top: 292, behavior: 'instant' })
    })

  it('keeps the view where it is when it is already within reach of the '
    + 'pin target', async () => {
    const { Harness, chatSdk, scrollTos, layout } = createContinuationHarness(
      400,
    )

    await mountSuspended(Harness)
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)
    layout.container!.scrollTop = 100
    scrollTos.length = 0

    chatSdk.status = 'submitted'
    await useNuxtApp().callHook('chat:continue')
    await nextTick()

    expect(scrollTos.at(-1)).toEqual({ top: 100, behavior: 'smooth' })
  })

  it('keeps the final placement at the position the view already had',
    async () => {
      const harness = createContinuationHarness(400)

      await mountSuspended(harness.Harness)
      await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)
      harness.layout.container!.scrollTop = 100
      harness.chatSdk.status = 'submitted'
      await useNuxtApp().callHook('chat:continue')
      await nextTick()
      harness.scrollTos.length = 0
      await finishContinuation(harness)

      expect(lastInstantScrollTop(harness.scrollTos))
        .toEqual({ top: 100, behavior: 'instant' })
    })

  it('moves to the pin target when the view is farther from it than the '
    + 'settled distance', async () => {
    const { Harness, chatSdk, scrollTos, layout } = createContinuationHarness(
      400,
    )

    await mountSuspended(Harness)
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)
    layout.container!.scrollTop = 130
    scrollTos.length = 0

    chatSdk.status = 'submitted'
    await useNuxtApp().callHook('chat:continue')
    await nextTick()

    expect(scrollTos.at(-1)).toEqual({ top: 88, behavior: 'smooth' })
  })

  function getMessageElement(
    harness: ReturnType<typeof createContinuationHarness>,
    role: 'user' | 'assistant',
  ) {
    return harness.layout.container!.querySelector<HTMLElement>(
      `[data-role="${role}"]`,
    )!
  }

  async function placeFinishedReply(
    harness: ReturnType<typeof createContinuationHarness>,
  ) {
    await mountSuspended(harness.Harness)
    await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)
    harness.chatSdk.status = 'submitted'
    await useNuxtApp().callHook('chat:continue')
    await nextTick()
    await finishContinuation(harness)
    harness.scrollTos.length = 0
  }

  describe('small talk of a voice chat', () => {
    it('moves the view to the new pair', async () => {
      const harness = createContinuationHarness(400)

      await mountSuspended(harness.Harness)
      await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)
      harness.scrollTos.length = 0

      await useNuxtApp().callHook('chat:voice-turns-shown')
      await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

      expect(harness.scrollTos[0]).toEqual({ top: 88, behavior: 'smooth' })
    })

    it('moves the view after the reader scrolled', async () => {
      const harness = createContinuationHarness(400)

      await placeFinishedReply(harness)
      harness.layout.container!.dispatchEvent(new Event('touchmove'))

      await useNuxtApp().callHook('chat:voice-turns-shown')
      await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

      expect(harness.scrollTos[0]).toEqual({ top: 88, behavior: 'smooth' })
    })

    it('leaves the view to a question that follows at once', async () => {
      const harness = createContinuationHarness(400)

      await placeFinishedReply(harness)

      await useNuxtApp().callHook('chat:voice-turns-shown')
      harness.chatSdk.status = 'submitted'
      await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)
      await nextTick()

      expect(harness.scrollTos).toEqual([])
    })
  })

  describe('late height changes', () => {
    it('places a finished reply again when the user message gets its real '
      + 'height, and shows the approval bubble', async () => {
      const harness = createContinuationHarness(1100, 1000)

      await placeFinishedReply(harness)
      defineBox(getMessageElement(harness, 'user'), { offsetHeight: 300 })
      await notifyContentResize()

      expect(harness.scrollTos).toEqual([
        { top: 292, behavior: 'instant' },
        { top: 212, behavior: 'instant' },
      ])
    })

    it('makes room for the hidden part of a user message taller than the '
      + 'viewport', async () => {
      const harness = createContinuationHarness(400)

      await placeFinishedReply(harness)
      defineBox(getMessageElement(harness, 'user'), { offsetHeight: 900 })
      harness.moveMessagesEnd(1240)
      await notifyContentResize()

      expect(harness.scrollTos[0]).toEqual({ top: 904, behavior: 'instant' })
      expect(harness.spacerHeights.at(-1)).toBe(464)
    })

    it('keeps the view and reveals the bubble again when only the reply '
      + 'grows', async () => {
      const harness = createContinuationHarness(1100, 1000)

      await placeFinishedReply(harness)
      harness.layout.container!.scrollTop = 140
      defineBox(getMessageElement(harness, 'assistant'), {
        offsetHeight: 940,
      })
      await notifyContentResize()

      expect(harness.scrollTos).toEqual([
        { top: 140, behavior: 'instant' },
        { top: 352, behavior: 'smooth' },
      ])
    })

    it('returns to the placement when a shorter reply made the browser move '
      + 'the view up', async () => {
      const harness = createContinuationHarness(400)

      await placeFinishedReply(harness)
      harness.layout.container!.scrollTop = 20
      defineBox(getMessageElement(harness, 'assistant'), {
        offsetHeight: 100,
      })
      await notifyContentResize()

      expect(harness.scrollTos[0]).toEqual({ top: 88, behavior: 'instant' })
    })

    it('places a pushed user message again without shrinking the spacer',
      async () => {
        const harness = createContinuationHarness(400)

        await placeFinishedReply(harness)
        harness.chatSdk.status = 'submitted'
        await useNuxtApp().callHook('chat:regenerate')
        await nextTick()

        const pushedSpacer = harness.spacerHeights.at(-1)!

        harness.scrollTos.length = 0
        harness.layout.container!.scrollTop = 1200
        defineBox(getMessageElement(harness, 'user'), { offsetHeight: 300 })
        harness.moveMessagesEnd(640)
        await notifyContentResize()

        expect(harness.spacerHeights.at(-1)).toBe(pushedSpacer)
        expect(harness.scrollTos).toEqual([{
          top: 1200 - (pushedSpacer - 464),
          behavior: 'instant',
        }])
      })

    const READER_ACTIONS: Array<[
      string,
      (harness: ReturnType<typeof createContinuationHarness>) => unknown,
    ]> = [
      ['a press on a message', (harness) => {
        return getMessageElement(harness, 'assistant').dispatchEvent(
          new Event('pointerdown', { bubbles: true }),
        )
      }],
      ['a touch scroll', (harness) => {
        return harness.layout.container!.dispatchEvent(new Event('touchmove'))
      }],
      ['a wheel event', (harness) => {
        return dispatchWheelAt(
          harness.layout.container!,
          performance.now() + WHEEL_AFTER_MOMENTUM_MS,
        )
      }],
      ['the Enter key', () => {
        return window.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'Enter',
          bubbles: true,
        }))
      }],
      ['the scroll button', () => {
        return useNuxtApp().callHook('chat:scroll-to-bottom')
      }],
      ['a new send', () => {
        return useNuxtApp().callHook('chat:submit', { text: 'Next' })
      }],
    ]

    async function startPushedReply(
      harness: ReturnType<typeof createContinuationHarness>,
    ) {
      await mountSuspended(harness.Harness)
      await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)
      harness.chatSdk.status = 'submitted'
      await useNuxtApp().callHook('chat:continue')
      await useNuxtApp().callHook('chat:regenerate')
      await nextTick()
      harness.layout.container!.scrollTop = 1200
      await vi.advanceTimersByTimeAsync(WHEEL_AFTER_MOMENTUM_MS)
      harness.scrollTos.length = 0
    }

    const PLAIN_PLACEMENT = { top: 88, behavior: 'instant' }

    it.each<[string, (typeof READER_ACTIONS)[number][1]]>([
      ['nothing', () => undefined],
      ...READER_ACTIONS.filter(([label]) => {
        return ['a press on a message', 'the Enter key'].includes(label)
      }),
    ])('places the reply that ends after %s', async (_label, act) => {
      const harness = createContinuationHarness(400)

      await startPushedReply(harness)
      await act(harness)
      await finishContinuation(harness)

      expect(harness.scrollTos).toContainEqual(PLAIN_PLACEMENT)
    })

    it.each<[string, (typeof READER_ACTIONS)[number][1]]>([
      ...READER_ACTIONS.filter(([label]) => {
        return ['a touch scroll', 'a wheel event', 'the scroll button']
          .includes(label)
      }),
      ['the End key', () => {
        return window.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'End',
          bubbles: true,
        }))
      }],
      ['a press on the scrollbar', (harness) => {
        return harness.layout.container!.dispatchEvent(
          new Event('pointerdown'),
        )
      }],
      ['a scroll that sent no event yet', (harness) => {
        harness.layout.container!.scrollTop = 5000
      }],
      ['a press and then a jump', (harness) => {
        getMessageElement(harness, 'assistant').dispatchEvent(
          new Event('pointerdown', { bubbles: true }),
        )
        harness.layout.container!.scrollTop = 5000
      }],
    ])('keeps the view when the reply ends after %s', async (_label, act) => {
      const harness = createContinuationHarness(400)

      await startPushedReply(harness)
      await act(harness)
      await nextTick()
      harness.scrollTos.length = 0
      await finishContinuation(harness)

      expect(harness.scrollTos).toEqual([])
    })

    it('places the next reply again after the reader scrolled during the '
      + 'last one', async () => {
      const harness = createContinuationHarness(400)

      await startPushedReply(harness)
      harness.layout.container!.dispatchEvent(new Event('touchmove'))
      await useNuxtApp().callHook('chat:submit', { text: 'Next' })
      await useNuxtApp().callHook('chat:regenerate')
      await finishContinuation(harness)

      expect(harness.scrollTos).toContainEqual(PLAIN_PLACEMENT)
    })

    it.each(READER_ACTIONS)('leaves the view alone after %s',
      async (_label, act) => {
        const harness = createContinuationHarness(400)

        await placeFinishedReply(harness)
        await act(harness)
        await nextTick()

        const spacerCount = harness.spacerHeights.length

        harness.scrollTos.length = 0
        defineBox(getMessageElement(harness, 'user'), { offsetHeight: 300 })
        await notifyContentResize()

        expect(harness.scrollTos).toEqual([])
        expect(harness.spacerHeights).toHaveLength(spacerCount)
      })

    function moveView(
      harness: ReturnType<typeof createContinuationHarness>,
      scrollTop: number,
    ) {
      harness.layout.container!.scrollTop = scrollTop
      harness.layout.container!.dispatchEvent(new Event('scroll'))
    }

    it('leaves the view alone after a jump from outside the messages when '
      + 'the reply was finished', async () => {
      const harness = createContinuationHarness(400)

      await placeFinishedReply(harness)
      moveView(harness, 88)
      await vi.advanceTimersByTimeAsync(WHEEL_AFTER_MOMENTUM_MS)
      moveView(harness, 60)
      moveView(harness, 10)
      defineBox(getMessageElement(harness, 'user'), { offsetHeight: 300 })
      await notifyContentResize()

      expect(harness.scrollTos).toEqual([])
    })

    it('leaves the view alone after a jump from outside the messages when '
      + 'the chat was only opened', async () => {
      const harness = createContinuationHarness(1100)

      await mountSuspended(harness.Harness)
      await useNuxtApp().callHook('chat-input:height', GROWN_INPUT_HEIGHT)
      await vi.advanceTimersByTimeAsync(INPUT_HEIGHT_DEBOUNCE_MS)

      expect(harness.scrollTos).toEqual([{ top: 2000, behavior: 'instant' }])

      moveView(harness, 1200)
      harness.scrollTos.length = 0
      await notifyContentResize()

      expect(harness.scrollTos).toEqual([{ top: 2000, behavior: 'instant' }])

      await vi.advanceTimersByTimeAsync(WHEEL_AFTER_MOMENTUM_MS)
      moveView(harness, 1100)
      harness.scrollTos.length = 0
      await notifyContentResize()

      expect(harness.scrollTos).toEqual([])
    })

    it('still follows while its own smooth scroll to the bubble runs',
      async () => {
        const harness = createContinuationHarness(1100, 1000)

        await placeFinishedReply(harness)
        await vi.advanceTimersByTimeAsync(WHEEL_AFTER_MOMENTUM_MS)
        moveView(harness, 100)
        moveView(harness, 180)
        moveView(harness, 212)
        defineBox(getMessageElement(harness, 'user'), { offsetHeight: 300 })
        await notifyContentResize()

        expect(harness.scrollTos[0]).toEqual({ top: 292, behavior: 'instant' })
      })

    it('still follows after the browser moved the view with the page size',
      async () => {
        const harness = createContinuationHarness(400)

        await placeFinishedReply(harness)
        moveView(harness, 88)
        await vi.advanceTimersByTimeAsync(WHEEL_AFTER_MOMENTUM_MS)
        defineBox(harness.layout.container!, { scrollHeight: 820 })
        moveView(harness, 20)
        defineBox(getMessageElement(harness, 'assistant'), {
          offsetHeight: 100,
        })
        await notifyContentResize()

        expect(harness.scrollTos[0]).toEqual({ top: 88, behavior: 'instant' })
      })

    it('still follows after typing in the composer', async () => {
      const harness = createContinuationHarness(400)
      const textarea = document.createElement('textarea')

      document.body.append(textarea)
      await placeFinishedReply(harness)
      textarea.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Enter',
        bubbles: true,
      }))
      defineBox(getMessageElement(harness, 'user'), { offsetHeight: 300 })
      await notifyContentResize()
      textarea.remove()

      expect(harness.scrollTos[0]).toEqual({ top: 292, behavior: 'instant' })
    })
  })

  describe('composer height after the turn was placed', () => {
    it('grows the spacer with the composer and stays at the end', async () => {
      const harness = createContinuationHarness(1100)

      await placeFinishedReply(harness)
      harness.layout.container!.scrollTop = 1200
      await useNuxtApp().callHook('chat-input:height', GROWN_INPUT_HEIGHT)
      await nextTick()

      expect(harness.spacerHeights.at(-1)).toBe(GROWN_INPUT_HEIGHT)
      expect(harness.scrollTos).toEqual([{ top: 2000, behavior: 'instant' }])
    })

    it('grows the spacer without moving a reader who is higher up',
      async () => {
        const harness = createContinuationHarness(1100)

        await placeFinishedReply(harness)
        harness.layout.container!.scrollTop = 600
        await useNuxtApp().callHook('chat-input:height', GROWN_INPUT_HEIGHT)
        await nextTick()

        expect(harness.spacerHeights.at(-1)).toBe(GROWN_INPUT_HEIGHT)
        expect(harness.scrollTos).toEqual([])
      })

    it('remembers the height of a composer with a typed draft and leaves '
      + 'the page alone', async () => {
      const harness = createContinuationHarness(1100, 1000)

      await placeFinishedReply(harness)

      const spacerCount = harness.spacerHeights.length

      await useNuxtApp().callHook('chat-input:height', GROWN_INPUT_HEIGHT, {
        isDraftTyped: true,
      })
      await nextTick()

      expect(harness.spacerHeights).toHaveLength(spacerCount)
      expect(harness.scrollTos).toEqual([])

      defineBox(getMessageElement(harness, 'assistant'), {
        offsetHeight: 940,
      })
      await notifyContentResize()

      expect(harness.scrollTos.at(-1)).toEqual({
        top: 212 + GROWN_INPUT_HEIGHT,
        behavior: 'smooth',
      })
    })
  })
})
