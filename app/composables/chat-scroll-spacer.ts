import type { Ref, ShallowRef } from 'vue'
import type { UIMessage } from 'ai'

type MessageData = {
  id: UIMessage['id']
  height: number
  offsetTop: number
}

/**
 * How the last turn was placed. It is kept until the reader moves the view
 * or something else takes over the scroll, so a later change of height can
 * be placed the same way again.
 */
type TurnPlacement = {
  kind: 'pushed' | 'finished' | 'bottom'
  scrollTop: number
}

/**
 * Where the app is taking the view, and how far the view was from there at
 * the last look, with the size of the page at that moment.
 */
type PlacedView = {
  target: number
  distance: number
  scrollHeight: number
  clientHeight: number
}

/**
 * Where the view was before the keyboard opened, and where the app moved it.
 */
type ViewBeforeKeyboard = {
  scrollTop: number
  liftedScrollTop: number
}

export interface ChatScrollSpacerOptions {
  scrollContainerRef: Ref<HTMLElement | null>
  messagesDomRefs: Readonly<ShallowRef<HTMLDivElement[] | null>>
  messagesEndRef: Ref<HTMLElement | null>
  chatSdk: ReturnType<typeof useChat>['chatSdk']
}

const INITIAL_SPACER_HEIGHT: number = 500
export const INITIAL_SPACER_PADDING: number = 12
const MESSAGES_GRID_CONTAINER_GAP_BETWEEN_MESSAGES: number = 12
const MESSAGE_3_LINES_HEIGHT: number = 100
const CONTINUATION_WHEEL_MOMENTUM_MS: number = 250
const CONTINUATION_PIN_MOVE_THRESHOLD: number = 2
const CONTINUATION_PIN_SETTLED_DISTANCE: number = 24
const SCROLL_TO_BOTTOM_DURATION_MS: number = 1000
const SCROLL_KEYS: ReadonlySet<string> = new Set([
  'PageUp',
  'PageDown',
  'Home',
  'End',
  'ArrowUp',
  'ArrowDown',
  ' ',
])
const READER_KEYS: ReadonlySet<string> = new Set([
  ...SCROLL_KEYS,
  'Enter',
  'Tab',
])

// Could be 100 for small chats
// but rendering many DOM elements for long conversations could take more time,
// so 150 is safer value
//
// Just wait for response from http://localhost:3000/chats/test?scenario=long&regenerate&messages=21
// Scroll to down,
// if chat input overlaps AI message (it's on the bottom of the screen)
// then increase the value
const DEFAULT_DELAY_TO_MEASURE_RENDERED_DOM_ELEMENTS: number = 150

export function useChatScrollSpacer(
  options: ChatScrollSpacerOptions,
) {
  const {
    scrollContainerRef,
    messagesDomRefs,
    messagesEndRef,
    chatSdk,
  } = options

  const nuxtApp = useNuxtApp()
  const { safeAreaTop, safeAreaBottom } = useDeviceSafeArea()
  const {
    bottomInset,
    windowScroll,
    isKeyboardOpen,
  } = useVisualViewportInset()

  const userMessageData = shallowRef<MessageData | null>(null)
  const assistantMessageData = shallowRef<MessageData | null>(null)
  const spacerHeight = shallowRef<number>(INITIAL_SPACER_HEIGHT)
  const inputHeight = shallowRef<number>(0)
  const reportedInputHeight = shallowRef<number>(0)

  const keyboardInset = computed<number>(() => {
    return isKeyboardOpen.value ? bottomInset.value : 0
  })

  const keyboardCoveredHeight = computed<number>(() => {
    return keyboardInset.value + windowScroll.value
  })

  /**
   * How much further the page must scroll while the keyboard is open. The end
   * of a long turn moves up with the composer. A short turn has free space
   * above the composer, and the keyboard uses that space first, so the turn
   * does not move above the screen.
   */
  const keyboardLift = computed<number>(() => {
    const covered = keyboardCoveredHeight.value
    const freeSpace = spacerHeight.value - inputHeight.value
      - INITIAL_SPACER_PADDING

    return Math.min(Math.max(covered - freeSpace, 0), covered)
  })

  const renderedSpacerHeight = computed<number>(() => {
    return spacerHeight.value + keyboardLift.value - windowScroll.value
  })

  const waitingForDimensions = shallowRef<boolean>(false)

  const capturedUserMessages = new Set<string>()
  const capturedAssistantMessages = new Set<string>()
  const assistantDebounceTimer = shallowRef<NodeJS.Timeout | null>(null)
  let lastAssistantMessageId: string | null = null
  const inputHeightTimer = shallowRef<NodeJS.Timeout | null>(null)
  const spacerComputedByPush = shallowRef<boolean>(false)
  const isInitialPageLoad = shallowRef<boolean>(true)
  let continuationScrollTarget: number | null = null
  let finalContinuationScrollTarget: number | null = null
  let hasUserTakenOverContinuationScroll: boolean = false
  let hasReaderMovedView: boolean = false
  let isPinFollowingUserMessage: boolean = false
  let continuationPinnedAt: number = 0
  let turnPlacement: TurnPlacement | null = null
  let turnPlacedAt: number = 0
  let placedView: PlacedView | null = null
  let viewBeforeKeyboard: ViewBeforeKeyboard | null = null
  let scrolledToBottomAt: number | null = null
  const route = useRoute('chats-slug')
  const messagesContentElement = computed<HTMLElement | null>(() => {
    return messagesEndRef.value?.parentElement ?? null
  })

  function getPushUserMessageBehaviorForLoad(): ScrollBehavior {
    if (!isInitialPageLoad.value) {
      return 'smooth'
    }

    isInitialPageLoad.value = false

    return 'instant'
  }

  function captureMessageDimensions() {
    if (!import.meta.client) {
      return
    }

    const last = messagesDomRefs.value?.at(-1)

    if (!last) {
      return
    }

    const role = last.dataset.role
    const messageId = last.dataset.messageId

    if (!role || !messageId) {
      return
    }

    switch (role) {
      case 'user':
        if (capturedUserMessages.has(messageId)) {
          return
        }

        setTimeout(() => {
          if (capturedUserMessages.has(messageId)) {
            return
          }

          capturedUserMessages.add(messageId)

          userMessageData.value = {
            id: messageId,
            height: last.offsetHeight,
            offsetTop: last.offsetTop,
          }

          if (!['submitted', 'streaming'].includes(chatSdk.status)) {
            pushUserMessageToTop('instant')

            return
          }

          pushUserMessageToTop(getPushUserMessageBehaviorForLoad())

          waitingForDimensions.value = false
        }, DEFAULT_DELAY_TO_MEASURE_RENDERED_DOM_ELEMENTS)

        break
      case 'assistant':
        if (capturedAssistantMessages.has(messageId)) {
          return
        }

        if (assistantDebounceTimer.value) {
          clearTimeout(assistantDebounceTimer.value)
        }

        if (lastAssistantMessageId !== messageId) {
          lastAssistantMessageId = messageId
        }

        assistantDebounceTimer.value = setTimeout(() => {
          assistantMessageData.value = {
            id: messageId,
            height: last.offsetHeight,
            offsetTop: last.offsetTop,
          }

          if (chatSdk.status === 'ready') {
            capturedAssistantMessages.add(messageId)

            adjustSpacerAfterResponse()
          }
        }, DEFAULT_DELAY_TO_MEASURE_RENDERED_DOM_ELEMENTS)

        break
      default:
        return
    }
  }

  onMounted(() => {
    captureMessageDimensions()

    setTimeout(() => {
      // If pushUserMessageToTop(getPushUserMessageBehaviorForLoad())
      // was not called in captureMessageDimensions for some reason,
      // we ensure that manual scroll will be instant on initial page load,
      // not smooth, to prevent wrong scroll position after loading the page.
      // but WILL be smooth manual push in case
      // pushUserMessageToTop(getPushUserMessageBehaviorForLoad())
      // was NOT called in captureMessageDimensions
      isInitialPageLoad.value = false
    }, 1000)
  })
  onUpdated(captureMessageDimensions)

  /**
   * The container is shorter while iOS keeps the window scrolled for the
   * keyboard. Turns are always placed for the full height, so the place stays
   * right when the keyboard closes.
   */
  function getContainerHeight(container: HTMLElement): number {
    return container.clientHeight + windowScroll.value
  }

  function rebroadcastSpacerChange(height: number) {
    nuxtApp.callHook('chat-spacer:changed', height)

    requestAnimationFrame(() => {
      nuxtApp.callHook('chat-spacer:changed', height)
    })
  }

  function rememberTurnPlacement(
    kind: TurnPlacement['kind'],
    scrollTop: number,
  ) {
    turnPlacement = { kind, scrollTop }
    turnPlacedAt = performance.now()
    trackPlacedView(scrollTop)
  }

  function endTurnPlacement() {
    turnPlacement = null
    isPinFollowingUserMessage = false
  }

  function releaseTurnPlacement() {
    endTurnPlacement()
    placedView = null
  }

  function handOverToReader() {
    hasReaderMovedView = true
    releaseTurnPlacement()
  }

  function trackPlacedView(target: number) {
    const container = scrollContainerRef.value

    if (!container) {
      return
    }

    placedView = {
      target,
      distance: Math.abs(container.scrollTop - target),
      scrollHeight: container.scrollHeight,
      clientHeight: container.clientHeight,
    }
  }

  /**
   * A reader who scrolled while the reply was growing keeps the view: only
   * the spacer gets its final height. A scroll of the last moment may not
   * have sent its event yet, so the position is checked here too.
   */
  async function adjustSpacerAfterResponse() {
    movePinWithUserMessage()
    onPlacedViewScroll()

    const pinnedScrollTarget = finalContinuationScrollTarget
    const shouldKeepView = pinnedScrollTarget === null
      ? hasReaderMovedView
      : hasUserTakenOverContinuationScroll

    continuationScrollTarget = null
    finalContinuationScrollTarget = null

    if (shouldKeepView) {
      await placeFinishedReply(null, 'smooth', true)

      return
    }

    await placeFinishedReply(pinnedScrollTarget)
  }

  async function placeFinishedReply(
    pinnedScrollTarget: number | null,
    revealBehavior: ScrollBehavior = 'smooth',
    shouldKeepView: boolean = false,
    scrollBehavior: ScrollBehavior = 'instant',
  ) {
    if (chatSdk.messages.length <= 1) {
      return
    }

    const container = scrollContainerRef.value
    const messagesEnd = messagesEndRef.value
    const userMessage = userMessageData.value
    const assistantMessage = assistantMessageData.value

    if (
      !container
      || !messagesEnd
      || !chatSdk.messages.length
      || !userMessage
      || !assistantMessage
    ) {
      return
    }

    const containerHeight = getContainerHeight(container)
    const scrollableSpace = containerHeight - inputHeight.value
    const userMessageHeight = userMessage.height
    const assistantMessageHeight = assistantMessage.height
    const conversationPairHeight = userMessageHeight + assistantMessageHeight
      + MESSAGES_GRID_CONTAINER_GAP_BETWEEN_MESSAGES

    /**
     * @description Default case
     * When the whole conversation pairs height is less
     * than the messages container height.
     * We set the spacer to push the user message
     */
    let resultSpacer: number
      = userMessage.offsetTop - safeAreaTop.value
        + containerHeight - messagesEnd.offsetTop
        - MESSAGES_GRID_CONTAINER_GAP_BETWEEN_MESSAGES

    let extraSpaceForScroll: number = 0

    /**
     * @description Special case
     * If the user message itself is taller than 3 lines,
     * we need to display only last 3 lines of it at the top,
     * so we add extra space for that.
     */
    let extraSpacerForTallUserMessage: number = 0

    if (userMessageHeight > MESSAGE_3_LINES_HEIGHT) {
      extraSpacerForTallUserMessage = userMessageHeight
        - MESSAGE_3_LINES_HEIGHT
        // unknown value in this formula to make it work properly
        + 4
    }

    if (conversationPairHeight > scrollableSpace) {
      if (userMessageHeight <= scrollableSpace) {
        /**
         * @description Excluding case
         * When the converstion pair (user + assistant message) is taller
         * than the available scrollable space (viewport - input).
         * We set the spacer to be equal to the input height.
         * Initial padding is not needed here
         * because it's compensated by gap between messages in the grid.
         * So, the calculation above is enough to cover different cases
         * Except this one.
         * Without scrolling we just need to keep initial padding
         * between the last message and the input area.
         *
         * But in case when the user message itself is taller than 3 lines,
         * we have to add extra space for that.
         */
        resultSpacer = inputHeight.value + extraSpacerForTallUserMessage
        extraSpaceForScroll = INITIAL_SPACER_PADDING
      } else {
        /**
         * @description Excluding case
         * When the user message alone is taller than the scrollable space,
         * the default formula has no room for its hidden part and turns
         * negative. The spacer needs the room to reach the last 3 lines,
         * and never less than the input height.
         */
        resultSpacer = Math.max(
          getSpacerHeightToReachScrollTarget(
            userMessage.offsetTop + extraSpacerForTallUserMessage,
            container,
            messagesEnd.offsetTop,
          ),
          inputHeight.value,
        )
      }
    } else {
      resultSpacer += extraSpacerForTallUserMessage
    }

    if (pinnedScrollTarget !== null) {
      resultSpacer = Math.max(
        resultSpacer,
        getSpacerHeightToReachScrollTarget(
          pinnedScrollTarget,
          container,
          messagesEnd.offsetTop,
        ),
      )
    }

    spacerHeight.value = resultSpacer

    await nextTick()

    if (shouldKeepView) {
      rebroadcastSpacerChange(resultSpacer)

      return
    }

    const plainScrollTarget = userMessage.offsetTop
      + extraSpacerForTallUserMessage
      - extraSpaceForScroll

    const scrollTarget = pinnedScrollTarget ?? plainScrollTarget

    container.scrollTo({ top: scrollTarget, behavior: scrollBehavior })

    rememberTurnPlacement('finished', scrollTarget)
    rebroadcastSpacerChange(resultSpacer)
    revealApprovalBubble(revealBehavior)
  }

  /**
   * Brings the approval bubble under the paused reply into view, above the
   * composer, after the reply was placed like any finished turn. A reply
   * that pauses for an approval is taller than the viewport more often than
   * not, and the bubble is the only thing the user has to act on. The
   * bubble's top never moves above the container's top. An absolute
   * `scrollTo` keeps a second call during the smooth scroll from adding
   * its distance again, as a relative `scrollBy` would in Chromium.
   */
  function revealApprovalBubble(behavior: ScrollBehavior = 'smooth') {
    const container = scrollContainerRef.value
    const bubble = container?.querySelector<HTMLElement>(
      '.js-tool-approval-bubble',
    )

    if (!container || !bubble) {
      return
    }

    const containerRect = container.getBoundingClientRect()
    const bubbleRect = bubble.getBoundingClientRect()
    const visibleBottom = containerRect.top + container.clientHeight
      - inputHeight.value
      - keyboardInset.value
      - INITIAL_SPACER_PADDING
    const overflow = bubbleRect.bottom - visibleBottom
    const roomAbove = bubbleRect.top - containerRect.top
      - INITIAL_SPACER_PADDING

    if (overflow <= 0 || roomAbove <= 0) {
      return
    }

    const scrollTarget = container.scrollTop + Math.min(overflow, roomAbove)

    container.scrollTo({ top: scrollTarget, behavior })
    trackPlacedView(scrollTarget)
  }

  /**
   * Small talk of a voice chat comes as a finished pair: the user message is
   * never the last one, so nothing measured or pinned it and the pair stayed
   * under the screen. It is placed like any finished turn, but smoothly,
   * because the view was not at this turn before. A question that follows at
   * once is pinned by its own message.
   */
  async function placeVoiceTurn() {
    releaseContinuationPin()
    releaseTurnPlacement()
    hasReaderMovedView = false

    await nextTick()

    const userMessageId = getLastUserMessageElement()?.dataset.messageId
    const lastElement = messagesDomRefs.value?.at(-1)
    const assistantMessageId = lastElement?.dataset.messageId

    if (
      !userMessageId
      || !assistantMessageId
      || lastElement?.dataset.role !== 'assistant'
    ) {
      return
    }

    if (assistantDebounceTimer.value) {
      clearTimeout(assistantDebounceTimer.value)
    }

    capturedUserMessages.add(userMessageId)
    capturedAssistantMessages.add(assistantMessageId)

    assistantDebounceTimer.value = setTimeout(() => {
      const currentElement = messagesDomRefs.value?.at(-1)

      if (
        ['submitted', 'streaming'].includes(chatSdk.status)
        || currentElement?.dataset.messageId !== assistantMessageId
      ) {
        return
      }

      userMessageData.value = readMessageData(getLastUserMessageElement())
      assistantMessageData.value = readMessageData(currentElement)
      spacerComputedByPush.value = true

      placeFinishedReply(null, 'smooth', false, 'smooth')
    }, DEFAULT_DELAY_TO_MEASURE_RENDERED_DOM_ELEMENTS)
  }

  function getLastUserMessageElement(): HTMLDivElement | null {
    return [...(messagesDomRefs.value ?? [])].reverse().find((element) => {
      return element.dataset.role === 'user'
    }) ?? null
  }

  /**
   * A request that continues the last reply (answered approvals, a resend
   * of those answers, an automatic tool round) has no new user message, so
   * nothing pinned it and the reply was already measured. It is placed like
   * a new send instead: the last user message is pinned to the top with
   * room for the reply to grow below it, and the reply is measured again
   * when it finishes, so `adjustSpacerAfterResponse()` gives it the final
   * layout of a plain send.
   */
  async function pinUserMessageForContinuation() {
    releaseTurnPlacement()

    const container = scrollContainerRef.value
    const messagesEnd = messagesEndRef.value
    const userElement = getLastUserMessageElement()
    const lastElement = messagesDomRefs.value?.at(-1)

    if (lastElement?.dataset.role === 'assistant') {
      const messageId = lastElement.dataset.messageId

      if (messageId) {
        capturedAssistantMessages.delete(messageId)
      }
    }

    if (!container || !messagesEnd || !userElement?.dataset.messageId) {
      return
    }

    const userMessage: MessageData = {
      id: userElement.dataset.messageId,
      height: userElement.offsetHeight,
      offsetTop: userElement.offsetTop,
    }
    const pinFormulaTarget = getContinuationPinTarget(userMessage)
    const scrollTarget = Math.abs(container.scrollTop - pinFormulaTarget)
      <= CONTINUATION_PIN_SETTLED_DISTANCE
      ? container.scrollTop
      : pinFormulaTarget

    const hasLeavingApprovalBubble = getLeavingApprovalBubbleHeight(
      messagesEnd,
    ) > 0

    userMessageData.value = userMessage
    spacerComputedByPush.value = true
    continuationScrollTarget = scrollTarget
    finalContinuationScrollTarget = scrollTarget
    hasUserTakenOverContinuationScroll = false
    hasReaderMovedView = false
    isPinFollowingUserMessage = true
    continuationPinnedAt = performance.now()
    turnPlacedAt = continuationPinnedAt
    spacerHeight.value = getSpacerHeightForScrollTarget(
      scrollTarget,
      container,
      messagesEnd,
    )

    await nextTick()

    const isPinMoveVisible = Math.abs(container.scrollTop - scrollTarget)
      > CONTINUATION_PIN_MOVE_THRESHOLD

    container.scrollTo({
      top: scrollTarget,
      behavior: hasLeavingApprovalBubble && isPinMoveVisible
        ? 'instant'
        : 'smooth',
    })

    rebroadcastSpacerChange(spacerHeight.value)
  }

  function getContinuationPinTarget(userMessage: MessageData): number {
    const extraForTallUserMessage = userMessage.height > MESSAGE_3_LINES_HEIGHT
      ? userMessage.height + 16 - MESSAGE_3_LINES_HEIGHT
      : 0

    return userMessage.offsetTop
      + extraForTallUserMessage
      - INITIAL_SPACER_PADDING
  }

  /**
   * The text of the user message can render after the reader answered the
   * approval (its Markdown parser loads with the first message), so the pin
   * was measured from an empty bubble. The stored targets move by as much as
   * the pin formula does, which keeps a view that was settled near the
   * formula at the same distance from it. A press in the messages ends this,
   * as in `onReaderKeydown()`: a box opened there must not move the view.
   */
  function movePinWithUserMessage(): boolean {
    const measured = userMessageData.value
    const current = readMessageData(getLastUserMessageElement())

    if (
      !isPinFollowingUserMessage
      || finalContinuationScrollTarget === null
      || !measured
      || !current
      || !hasMessageMoved(measured, current)
    ) {
      return false
    }

    const scrollTarget = finalContinuationScrollTarget
      + getContinuationPinTarget(current)
      - getContinuationPinTarget(measured)

    userMessageData.value = current
    finalContinuationScrollTarget = scrollTarget

    if (continuationScrollTarget !== null) {
      continuationScrollTarget = scrollTarget
    }

    return true
  }

  /**
   * The approval bubble message leaves the page as soon as its tool settles,
   * which moves `messagesEnd` up by that message's height plus its top
   * margin. The pin spacer is sized as if it had left already, so the page
   * keeps its height and `scrollTop` is never clamped, not even for the one
   * layout between the removal and the first resize notification.
   */
  function getLeavingApprovalBubbleHeight(messagesEnd: HTMLElement): number {
    const bubbleMessage = scrollContainerRef.value
      ?.querySelector<HTMLElement>('.js-tool-approval-bubble')
      ?.closest<HTMLElement>('.js-tool-approval-message')

    if (!bubbleMessage) {
      return 0
    }

    const marginTop = Number.parseFloat(
      getComputedStyle(bubbleMessage).marginTop,
    ) || 0

    return Math.max(
      messagesEnd.getBoundingClientRect().top
      - bubbleMessage.getBoundingClientRect().top
      + marginTop,
      0,
    )
  }

  function getSpacerHeightToReachScrollTarget(
    scrollTarget: number,
    container: HTMLElement,
    contentEnd: number,
  ): number {
    return scrollTarget - contentEnd + getContainerHeight(container)
  }

  function getSpacerHeightForScrollTarget(
    scrollTarget: number,
    container: HTMLElement,
    messagesEnd: HTMLElement,
  ): number {
    return Math.max(
      getSpacerHeightToReachScrollTarget(
        scrollTarget,
        container,
        messagesEnd.offsetTop - getLeavingApprovalBubbleHeight(messagesEnd),
      ),
      inputHeight.value + INITIAL_SPACER_PADDING,
    )
  }

  /**
   * The continuation pin sizes the spacer from the layout at the moment the
   * request starts, when the approval bubble is still under the reply. The
   * bubble leaves as soon as the tool part settles, which moves
   * `messagesEnd` up and shrinks `scrollHeight`, so the browser clamps
   * `scrollTop` and the pinned user message slides down until the finished
   * reply is placed. A content resize while a continuation is pending
   * grows the spacer back to what the pin needs and returns to the pin
   * target, unless the user scrolled in the meantime. The same happens when
   * the user message gets its real height only now.
   */
  async function keepContinuationPinned() {
    const hasPinMoved = movePinWithUserMessage()
    const scrollTarget = continuationScrollTarget
    const container = scrollContainerRef.value
    const messagesEnd = messagesEndRef.value

    if (scrollTarget === null || !container || !messagesEnd) {
      return
    }

    const neededSpacer = getSpacerHeightForScrollTarget(
      scrollTarget,
      container,
      messagesEnd,
    )

    if (!hasPinMoved && neededSpacer <= spacerHeight.value) {
      return
    }

    spacerHeight.value = Math.max(spacerHeight.value, neededSpacer)

    await nextTick()

    if (continuationScrollTarget === null) {
      return
    }

    if (!hasUserTakenOverContinuationScroll) {
      container.scrollTo({ top: scrollTarget, behavior: 'instant' })
    }

    rebroadcastSpacerChange(spacerHeight.value)
  }

  function readMessageData(
    element: HTMLElement | null | undefined,
  ): MessageData | null {
    if (!element?.dataset.messageId) {
      return null
    }

    return {
      id: element.dataset.messageId,
      height: element.offsetHeight,
      offsetTop: element.offsetTop,
    }
  }

  function hasMessageMoved(
    measured: MessageData | null,
    current: MessageData | null,
  ): boolean {
    return !!measured
      && !!current
      && measured.id === current.id
      && (
        measured.height !== current.height
        || measured.offsetTop !== current.offsetTop
      )
  }

  /**
   * A message is measured a fixed time after it rendered, but its text comes
   * from an async Markdown component, and images, cards and notes can arrive
   * later still. The turn placed from the old height is then wrong: a long
   * user message pushes the reply and its approval bubble under the
   * composer. Every content resize places the turn again from the real
   * heights, the way it was placed before, until the reader moves the view.
   */
  async function onMessagesResize() {
    if (continuationScrollTarget !== null) {
      await keepContinuationPinned()

      return
    }

    if (placedView) {
      trackPlacedView(placedView.target)
    }

    switch (turnPlacement?.kind) {
      case 'pushed':
        await followPushedUserMessage(turnPlacement.scrollTop)

        break
      case 'finished':
        await followFinishedReply(turnPlacement.scrollTop)

        break
      case 'bottom':
        scrollToContentBottom()

        break
      default:
        return
    }
  }

  /**
   * The spacer never shrinks here: the reply may already be growing below
   * the user message, and a reasoning box that collapses later needs the
   * room. The scroll target leaves out what the spacer has to spare.
   */
  async function followPushedUserMessage(previousScrollTop: number) {
    const container = scrollContainerRef.value
    const messagesEnd = messagesEndRef.value
    const userMessage = readMessageData(getLastUserMessageElement())

    if (
      !container
      || !messagesEnd
      || !userMessage
      || !hasMessageMoved(userMessageData.value, userMessage)
    ) {
      return
    }

    const isSettled = Math.abs(container.scrollTop - previousScrollTop)
      <= CONTINUATION_PIN_SETTLED_DISTANCE
    const neededSpacer = getPushSpacerHeight(
      userMessage,
      container,
      messagesEnd,
    )

    userMessageData.value = userMessage
    spacerHeight.value = Math.max(spacerHeight.value, neededSpacer)

    await nextTick()

    const scrollTarget = container.scrollHeight - container.clientHeight
      - (spacerHeight.value - neededSpacer)

    container.scrollTo({
      top: scrollTarget,
      behavior: isSettled ? 'instant' : 'smooth',
    })

    rememberTurnPlacement('pushed', scrollTarget)
    rebroadcastSpacerChange(spacerHeight.value)
  }

  /**
   * When only the reply changed, the view stays where it is (or returns to
   * the placement if a shorter page clamped it) and only the spacer and the
   * approval bubble follow.
   */
  async function followFinishedReply(previousScrollTop: number) {
    const container = scrollContainerRef.value
    const lastElement = messagesDomRefs.value?.at(-1)
    const userMessage = readMessageData(getLastUserMessageElement())
    const assistantMessage = lastElement?.dataset.role === 'assistant'
      ? readMessageData(lastElement)
      : null

    if (!container || !userMessage || !assistantMessage) {
      return
    }

    const hasUserMessageMoved = hasMessageMoved(
      userMessageData.value,
      userMessage,
    )

    if (
      !hasUserMessageMoved
      && !hasMessageMoved(assistantMessageData.value, assistantMessage)
    ) {
      return
    }

    userMessageData.value = userMessage
    assistantMessageData.value = assistantMessage

    if (hasUserMessageMoved) {
      await placeFinishedReply(null, 'instant')

      return
    }

    await placeFinishedReply(Math.max(container.scrollTop, previousScrollTop))
  }

  function scrollToContentBottom() {
    const container = scrollContainerRef.value

    if (!container) {
      return
    }

    container.scrollTo({ top: container.scrollHeight, behavior: 'instant' })
    rememberTurnPlacement('bottom', container.scrollTop)
    rebroadcastSpacerChange(spacerHeight.value)
  }

  function releaseContinuationPin() {
    continuationScrollTarget = null
    finalContinuationScrollTarget = null
  }

  function markUserTakeoverOfContinuationScroll() {
    hasUserTakenOverContinuationScroll = true
  }

  function isEditableElement(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) {
      return false
    }

    return target.isContentEditable
      || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
  }

  /**
   * Any press in the messages ends the placement, not only a scroll: a
   * reader who opens a box must not be moved because the box grew. Only a
   * scroll key or a press on the scrollbar moves the view, so after any
   * other press the finished reply is still placed.
   */
  function onReaderKeydown(event: KeyboardEvent) {
    if (!READER_KEYS.has(event.key) || isEditableElement(event.target)) {
      return
    }

    if (SCROLL_KEYS.has(event.key)) {
      handOverToReader()

      return
    }

    endTurnPlacement()
  }

  function onReaderPointerdown(event: PointerEvent) {
    if (event.target === scrollContainerRef.value) {
      handOverToReader()

      return
    }

    endTurnPlacement()
  }

  function onReaderWheel(event: WheelEvent) {
    if (event.timeStamp - turnPlacedAt < CONTINUATION_WHEEL_MOMENTUM_MS) {
      return
    }

    handOverToReader()
  }

  /**
   * A jump can start outside the messages: a file in the Chat panel scrolls
   * to its message with no input event here. The app's own smooth scroll
   * only comes closer to its target, and a shorter or longer page moves the
   * view together with a new page size. A view that moves away from the
   * target on an unchanged page was moved by something else, so the
   * placement ends. The momentum window is the same as in `onReaderWheel()`.
   */
  function onPlacedViewScroll() {
    const container = scrollContainerRef.value

    if (!container || !placedView) {
      return
    }

    const { target, distance, scrollHeight, clientHeight } = placedView
    const movedAway = Math.abs(container.scrollTop - target) - distance
    const hasSamePageSize = container.scrollHeight === scrollHeight
      && container.clientHeight === clientHeight
    const isMomentum = performance.now() - turnPlacedAt
      < CONTINUATION_WHEEL_MOMENTUM_MS

    if (!hasSamePageSize || isMomentum || movedAway <= 0) {
      trackPlacedView(target)

      return
    }

    if (movedAway > CONTINUATION_PIN_MOVE_THRESHOLD) {
      handOverToReader()
    }
  }

  /**
   * A wheel event within the momentum window of the pin is the tail of a
   * trackpad scroll that started before the pin, not a new user decision.
   */
  function onContinuationWheel(event: WheelEvent) {
    const elapsedSincePin = event.timeStamp - continuationPinnedAt

    if (elapsedSincePin < CONTINUATION_WHEEL_MOMENTUM_MS) {
      return
    }

    markUserTakeoverOfContinuationScroll()
  }

  function onContinuationKeydown(event: KeyboardEvent) {
    if (
      !SCROLL_KEYS.has(event.key)
      || isEditableElement(event.target)
    ) {
      return
    }

    markUserTakeoverOfContinuationScroll()
  }

  function onContinuationPointerdown(event: PointerEvent) {
    if (event.target !== scrollContainerRef.value) {
      return
    }

    markUserTakeoverOfContinuationScroll()
  }

  useResizeObserver(messagesContentElement, onMessagesResize)
  useEventListener(
    scrollContainerRef,
    'scroll',
    onPlacedViewScroll,
    { passive: true },
  )
  useEventListener(
    scrollContainerRef,
    'wheel',
    onReaderWheel,
    { passive: true },
  )
  useEventListener(
    scrollContainerRef,
    'touchmove',
    handOverToReader,
    { passive: true },
  )
  useEventListener(
    scrollContainerRef,
    'pointerdown',
    onReaderPointerdown,
    { passive: true },
  )
  useEventListener('keydown', onReaderKeydown, { passive: true })
  useEventListener(
    scrollContainerRef,
    'wheel',
    onContinuationWheel,
    { passive: true },
  )
  useEventListener(
    scrollContainerRef,
    'touchmove',
    markUserTakeoverOfContinuationScroll,
    { passive: true },
  )
  useEventListener(
    scrollContainerRef,
    'pointerdown',
    onContinuationPointerdown,
    { passive: true },
  )
  useEventListener('keydown', onContinuationKeydown, { passive: true })

  function getPushSpacerHeight(
    userMessage: MessageData,
    container: HTMLElement,
    messagesEnd: HTMLElement,
  ): number {
    const spacer = userMessage.offsetTop - messagesEnd.offsetTop
      + getContainerHeight(container) - INITIAL_SPACER_PADDING

    if (userMessage.height <= MESSAGE_3_LINES_HEIGHT) {
      return spacer
    }

    return spacer + userMessage.height + 16 - MESSAGE_3_LINES_HEIGHT
  }

  async function pushUserMessageToTop(behavior: ScrollBehavior = 'smooth') {
    releaseContinuationPin()
    releaseTurnPlacement()
    hasReaderMovedView = false

    const container = scrollContainerRef.value
    const messagesEnd = messagesEndRef.value

    if (!container || !userMessageData.value || !messagesEnd) {
      messagesEndRef?.value?.scrollIntoView({ behavior })

      return
    }

    const resultSpacer = getPushSpacerHeight(
      userMessageData.value,
      container,
      messagesEnd,
    )

    spacerComputedByPush.value = true
    spacerHeight.value = resultSpacer

    await nextTick()

    messagesEndRef?.value?.scrollIntoView({
      behavior,
    })

    rememberTurnPlacement(
      'pushed',
      container.scrollHeight - container.clientHeight,
    )
    rebroadcastSpacerChange(resultSpacer)
  }

  async function resetSpacer() {
    spacerHeight.value = inputHeight.value

    await nextTick()
  }

  // The clarify topic bubble and the research pending block are rendered as
  // siblings of the message list, not messages themselves, so
  // captureMessageDimensions() never measures them the way a regular user
  // message is measured. getResearchTurnAnchorTop() finds whichever of the
  // two research-turn entry points is currently rendered: the clarify topic
  // bubble (tagged with .js-research-turn-anchor, see [slug].vue) for the
  // clarify-question flow, or the last measured user message for the
  // startResearchJob-after-answers flow. Both share the same offsetParent as
  // messagesEndRef (Chat/Container.vue's single positioned root), so their
  // offsetTop values are directly comparable.
  function getResearchTurnAnchorTop(): number | null {
    const container = scrollContainerRef.value

    if (!container) {
      return null
    }

    const clarifyTopic = container.querySelector<HTMLElement>(
      '.js-research-turn-anchor',
    )

    if (clarifyTopic) {
      return clarifyTopic.offsetTop
    }

    const last = messagesDomRefs.value?.at(-1)

    if (last && last.dataset.role === 'user') {
      return last.offsetTop
    }

    return null
  }

  // Round-8 issue #6: mirrors pushUserMessageToTop()'s pin-to-top math so a
  // research turn in an existing chat behaves like a regular turn instead of
  // collapsing back to the bottom — reusing spacerComputedByPush means the
  // chat-input:height hook won't clobber this reserved height while either
  // entry point is showing. When the anchor can't be measured yet (nothing
  // rendered, or a turn taller than the viewport), this falls back to the
  // round-4 input-clearance floor so the fixed ChatInput never overlaps the
  // clarify form's, pending block's, or pending-image skeleton's buttons on
  // mobile. Also used to reserve space for the pending image-generation
  // skeleton up front (see [slug].vue), so the phantom-to-real skeleton swap
  // grows inside already-reserved space instead of needing a later re-pin.
  async function reservePinnedSpace(
    behavior: ScrollBehavior = 'smooth',
  ): Promise<void> {
    releaseContinuationPin()
    releaseTurnPlacement()
    hasReaderMovedView = false
    spacerComputedByPush.value = true

    const container = scrollContainerRef.value
    const messagesEnd = messagesEndRef.value
    const anchorTop = getResearchTurnAnchorTop()

    if (!container || !messagesEnd || anchorTop === null) {
      spacerHeight.value = inputHeight.value + INITIAL_SPACER_PADDING
    } else {
      const pinSpacer = anchorTop - messagesEnd.offsetTop
        + getContainerHeight(container) - INITIAL_SPACER_PADDING

      spacerHeight.value = Math.max(
        pinSpacer,
        inputHeight.value + INITIAL_SPACER_PADDING,
        0,
      )
    }

    await nextTick()

    messagesEndRef?.value?.scrollIntoView({ behavior })

    rebroadcastSpacerChange(spacerHeight.value)
  }

  function shouldResetSpacerOnScrollToBottom(): boolean {
    const container = scrollContainerRef.value
    const userMessage = userMessageData.value
    const assistantMessage = assistantMessageData.value

    if (!container || !userMessage || !assistantMessage) {
      return true
    }

    const scrollableSpace: number = getContainerHeight(container)
      - inputHeight.value
    const lastPairHeight: number = userMessage.height
      + assistantMessage.height
      + MESSAGES_GRID_CONTAINER_GAP_BETWEEN_MESSAGES

    return lastPairHeight > scrollableSpace
  }

  watch(() => chatSdk.status, (status) => {
    if (status === 'ready') {
      continuationScrollTarget = null
    }

    if (status === 'error') {
      releaseContinuationPin()
    }
  })

  watch(() => route.params.slug, () => {
    releaseContinuationPin()
    releaseTurnPlacement()
    hasReaderMovedView = false
  })

  nuxtApp.hook('chat:submit', () => {
    releaseContinuationPin()
    releaseTurnPlacement()
    hasReaderMovedView = false
    viewBeforeKeyboard = null
    scrolledToBottomAt = null
    spacerComputedByPush.value = false
    waitingForDimensions.value = true
  })

  nuxtApp.hook('chat:scroll-to-bottom', async () => {
    releaseContinuationPin()
    handOverToReader()
    viewBeforeKeyboard = null
    scrolledToBottomAt = performance.now()

    if (shouldResetSpacerOnScrollToBottom()) {
      await resetSpacer()
    }

    messagesEndRef?.value?.scrollIntoView({ behavior: 'smooth' })

    rebroadcastSpacerChange(spacerHeight.value)
  })

  /**
   * @description
   * Adjust spacer height on initial page load
   * when chat input height is known on client side.
   * Do it only once when inputHeight is not set yet.
   * Because the textarea could be resized on typing,
   * depends on the length of the input.
   */
  nuxtApp.hook('chat-input:height', (height, options) => {
    reportedInputHeight.value = height
    inputHeight.value = getInputClearance(height)

    if (options?.isDraftTyped) {
      return
    }

    scheduleFitSpacerToInputHeight()
    growSpacerToClearInput()
  })

  /**
   * A composer that grows after the turn was placed (a setting tile, an
   * attached file) would cover the end of the reply for good, because the
   * page ends at the old composer height. The spacer grows with it, and a
   * reader at the very end stays there.
   */
  async function growSpacerToClearInput() {
    const container = scrollContainerRef.value

    if (
      !container
      || !spacerComputedByPush.value
      || spacerHeight.value >= inputHeight.value
    ) {
      return
    }

    const isAtBottom = container.scrollHeight - container.clientHeight
      - container.scrollTop <= CONTINUATION_PIN_MOVE_THRESHOLD

    spacerHeight.value = inputHeight.value

    await nextTick()

    if (isAtBottom) {
      container.scrollTo({ top: container.scrollHeight, behavior: 'instant' })
    }

    rebroadcastSpacerChange(spacerHeight.value)
  }

  /**
   * Keeps the messages above the composer when the keyboard takes `growth`
   * more of the chat. Only what the composer would cover is scrolled, so a
   * short last turn stays where it is. A tap on the collapsed composer has
   * just started a scroll to the end, and that scroll goes on to the new end.
   */
  function followOpeningKeyboard(growth: number) {
    const container = scrollContainerRef.value

    if (!container) {
      return
    }

    const pageEnd = container.scrollHeight - container.clientHeight

    if (
      scrolledToBottomAt !== null
      && performance.now() - scrolledToBottomAt < SCROLL_TO_BOTTOM_DURATION_MS
    ) {
      container.scrollTo({ top: pageEnd, behavior: 'smooth' })

      return
    }

    const freeSpace = Math.max(
      renderedSpacerHeight.value - inputHeight.value - keyboardInset.value
      - INITIAL_SPACER_PADDING,
      0,
    )
    const scrollTop = container.scrollTop
    const covered = pageEnd - scrollTop - freeSpace
    const lift = Math.min(Math.max(covered, 0), growth)

    if (!lift) {
      return
    }

    container.scrollBy({ top: lift, behavior: 'instant' })
    viewBeforeKeyboard = {
      scrollTop: isViewLiftedByKeyboard(viewBeforeKeyboard, scrollTop, pageEnd)
        ? viewBeforeKeyboard.scrollTop
        : scrollTop,
      liftedScrollTop: scrollTop + lift,
    }
  }

  /** False as soon as the reader scrolled after the keyboard moved the view. */
  function isViewLiftedByKeyboard(
    view: ViewBeforeKeyboard | null,
    scrollTop: number,
    pageEnd: number,
  ): view is ViewBeforeKeyboard {
    return !!view
      && Math.abs(scrollTop - Math.min(view.liftedScrollTop, pageEnd))
      <= CONTINUATION_PIN_MOVE_THRESHOLD
  }

  /**
   * The keyboard gives `shrinkage` of the chat back, because it closed or got
   * shorter. A reader who did not scroll goes back by the same amount, never
   * further than the view from before the keyboard. The page gets shorter too,
   * and WebKit does not pull `scrollTop` back to its new end, so a view past
   * the end is moved there.
   */
  function followClosingKeyboard(shrinkage: number) {
    const container = scrollContainerRef.value
    const view = viewBeforeKeyboard

    viewBeforeKeyboard = null

    if (!container) {
      return
    }

    const pageEnd = container.scrollHeight - container.clientHeight
    let scrollTarget = Math.min(container.scrollTop, pageEnd)

    if (isViewLiftedByKeyboard(view, scrollTarget, pageEnd)) {
      scrollTarget = Math.min(
        Math.max(view.liftedScrollTop - shrinkage, view.scrollTop),
        pageEnd,
      )
      viewBeforeKeyboard = {
        scrollTop: view.scrollTop,
        liftedScrollTop: scrollTarget,
      }
    }

    if (container.scrollTop !== scrollTarget) {
      container.scrollTo({ top: scrollTarget, behavior: 'instant' })
    }

    if (!keyboardCoveredHeight.value) {
      viewBeforeKeyboard = null
    }
  }

  watch(isKeyboardOpen, () => {
    if (reportedInputHeight.value) {
      inputHeight.value = getInputClearance(reportedInputHeight.value)
    }
  }, { flush: 'sync' })

  /**
   * iOS makes room for the keyboard in two ways: it covers the page, and the
   * composer is lifted by the inset, or it scrolls the window, and the page
   * hides the same amount of the chat above the screen. Both together are the
   * height the chat loses.
   */
  watch(
    [keyboardInset, keyboardCoveredHeight],
    ([inset, covered], [previousInset, previousCovered]) => {
      if (covered > previousCovered) {
        followOpeningKeyboard(covered - previousCovered)
      } else {
        followClosingKeyboard(previousCovered - covered)
      }

      rebroadcastSpacerChange(renderedSpacerHeight.value)

      if (inset !== previousInset) {
        scheduleFitSpacerToInputHeight()
      }
    },
    { flush: 'post' },
  )

  /**
   * A draft that grows the composer while the keyboard is open can use up the
   * free space under a short turn, which moves the end of the page. A view at
   * the end follows it, or the composer would collapse under the typed text.
   * When the draft gets shorter, a view past the new end moves back to it.
   */
  watch(
    [keyboardCoveredHeight, keyboardLift, inputHeight],
    (
      [covered, lift, height],
      [previousCovered, previousLift, previousHeight],
    ) => {
      const container = scrollContainerRef.value
      const growth = lift - previousLift

      if (
        !container
        || covered !== previousCovered
        || height === previousHeight
        || !growth
      ) {
        return
      }

      const pageEnd = container.scrollHeight - container.clientHeight
      const previousPageEnd = pageEnd - growth
      const wasAtEnd = container.scrollTop
        >= previousPageEnd - CONTINUATION_PIN_MOVE_THRESHOLD

      if (wasAtEnd) {
        container.scrollTo({ top: pageEnd, behavior: 'instant' })
      }

      rebroadcastSpacerChange(renderedSpacerHeight.value)
    },
    { flush: 'post' },
  )

  /**
   * The closed composer hangs its safe-area padding below the screen edge,
   * so that part never covers a message. While the keyboard is open the
   * composer drops that padding; its lift is added by `keyboardInset`.
   */
  function getInputClearance(height: number): number {
    if (isKeyboardOpen.value) {
      return height
    }

    return height - safeAreaBottom.value
  }

  function scheduleFitSpacerToInputHeight() {
    if (!scrollContainerRef.value || spacerComputedByPush.value) {
      return
    }

    if (inputHeightTimer.value) {
      clearTimeout(inputHeightTimer.value)
    }

    inputHeightTimer.value = setTimeout(
      fitSpacerToInputHeight,
      DEFAULT_DELAY_TO_MEASURE_RENDERED_DOM_ELEMENTS,
    )
  }

  async function fitSpacerToInputHeight() {
    const lastMessage = chatSdk.messages.at(-1)

    if (userMessageData.value || lastMessage?.role === 'user') {
      return
    }

    spacerHeight.value = inputHeight.value

    await nextTick()

    scrollToContentBottom()
  }

  nuxtApp.hook('chat:regenerate', pushUserMessageToTop)
  nuxtApp.hook('chat:continue', pinUserMessageForContinuation)
  nuxtApp.hook('chat:voice-turns-shown', placeVoiceTurn)

  return {
    spacerHeight: renderedSpacerHeight,
    hiddenTopHeight: windowScroll,
    pushUserMessageToTop,
    waitingForDimensions,
    reservePinnedSpace,
  }
}
