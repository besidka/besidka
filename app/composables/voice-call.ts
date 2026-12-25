import { parseError } from 'evlog'
import type {
  VoiceCallEndResponse,
  VoiceCallStartResponse,
  VoiceCallUsageResponse,
  VoiceCallUsage,
  VoiceChatModel,
  VoiceChatPrice,
} from '#shared/types/voice-chat.d'
import {
  computeVoiceCallCost,
  describeVoiceChatRecipients,
  findVoiceChatModel,
  findVoiceChatModelToPick,
  getVoiceChatKeyProviderId,
  getVoiceChatRoute,
  resolveVoiceChatModel,
  VOICE_CHAT_FEATURE_KEY,
  VOICE_CHAT_MAX_TURN_CHARACTERS,
  VOICE_CHAT_MAX_TURNS_PER_REQUEST,
  VOICE_CHAT_ROUTE_IDS,
} from '#shared/utils/voice-chat'
import type {
  VoiceChatClientEndReason,
  VoiceChatEndReason,
  VoiceChatRouteId,
} from '#shared/utils/voice-chat'
import { ulid } from 'ulid'
import type {
  VoiceCallChat,
  VoiceCallNotice,
  VoiceCallSavedTurn,
  VoiceCallStatus,
} from '~/types/voice-call'
import type { VoiceLocalTurn } from '~/utils/voice-chat/bridge'
import type { VoiceCall } from '~/utils/voice-chat/call'
import { createVoiceCall } from '~/utils/voice-chat/call'
import { playHeardSound } from '~/utils/voice-chat/heard-sound'
import type { VoiceLevel, VoiceLevelMeter } from '~/utils/voice-chat/level-meter'
import { isIosInstalledApp } from '~/composables/ios-in-app-browser'
import { createLevelMeter } from '~/utils/voice-chat/level-meter'
import type { VoiceTransport } from '~/utils/voice-chat/transport'
import { VoiceTransportError } from '~/utils/voice-chat/transport'
import { createVoiceTransport } from '~/utils/voice-chat/transports'
import {
  openVoiceMicrophone,
  releaseVoiceAudioSession,
  VoiceInputPermissionError,
} from '~/utils/voice-input/capture'

const CALLS_URL = '/api/v1/voice-chat/calls'

const USAGE_REPORT_INTERVAL_MS = 60_000

/** Between two tool rounds a reply looks finished for a moment. */
const REPLY_SETTLE_MS = 400

/** A page change unbinds the old page before the new one is ready. */
const PAGE_CHANGE_GRACE_MS = 2_000

/** The server refuses small talk while a reply runs, so it is sent again. */
const TURN_RETRY_DELAYS_MS = [2_000, 5_000, 10_000, 20_000, 40_000]

/** How long the page of a chat created by voice may take to open. */
const CHAT_OPEN_TIMEOUT_MS = 20_000

const HIDDEN_APP_LIMIT_MS = 30_000

const KEY_PROBLEM_CODES = [
  'voice-chat-no-credits',
  'voice-chat-key-expired',
  'voice-chat-key-refused',
]

const SILENT_LEVEL: VoiceLevel = { level: 0, voice: false }

interface ActiveCall {
  id: string | null
  price: VoiceChatPrice | null
  call: VoiceCall
  transport: VoiceTransport
  microphone: MediaStream
  speaker: HTMLAudioElement
  audioContext: AudioContext
  meter: VoiceLevelMeter
  usage: VoiceCallUsage
  isEnding: boolean
  /** The user pressed Stop and has not spoken since. */
  isSilenced: boolean
  endReason: VoiceChatEndReason | null
  /**
   * The chat of this call, never the one on the screen: another chat may
   * open while the call ends. Null until the first question of a new chat.
   */
  chatSlug: string | null
  isCreatingChat: boolean
  onChatOpened: (() => void) | null
}

/**
 * One call per tab. It lives outside of the components, because a call that
 * starts on the new chat page goes on in the chat that its first question
 * creates.
 */
let active: ActiveCall | null = null
/** Changes when a start is canceled before there is a call to end. */
let startAttempt = 0
/** Shared, because one component may start a call and another one end it. */
const wakeLock = useWakeLock()
let chat: VoiceCallChat | null = null
let stopReplyWatch: (() => void) | null = null
/** The first question of a new chat, which the chat page sends itself. */
let questionMessageId: string | null = null
let pendingTurns: VoiceCallSavedTurn[] = []
let turnsFlush: Promise<boolean> = Promise.resolve(true)
let settleTimer: ReturnType<typeof setTimeout> | undefined
let pageChangeTimer: ReturnType<typeof setTimeout> | undefined
let hiddenTimer: ReturnType<typeof setTimeout> | undefined
let usageTimer: ReturnType<typeof setInterval> | undefined
let clockTimer: ReturnType<typeof setInterval> | undefined

function toSavedTurn(turn: VoiceLocalTurn): VoiceCallSavedTurn {
  return {
    userMessageId: ulid(),
    assistantMessageId: ulid(),
    userText: turn.userText.slice(0, VOICE_CHAT_MAX_TURN_CHARACTERS),
    assistantText: turn.assistantText.slice(0, VOICE_CHAT_MAX_TURN_CHARACTERS),
  }
}

function toEndReason(reason: VoiceChatEndReason): VoiceChatClientEndReason {
  return reason === 'replaced' ? 'provider' : reason
}

function isVoiceCallSupported(): boolean {
  return window.isSecureContext
    && Boolean(navigator.mediaDevices?.getUserMedia)
    && typeof RTCPeerConnection !== 'undefined'
}

export function useVoiceCall() {
  const nuxtApp = useNuxtApp()
  const feature = useFeature(VOICE_CHAT_FEATURE_KEY)
  const { savedKeyProviderIds } = useUserKeys()
  const { voiceChat: settings, setVoiceChat } = useUserSetting()
  const { handleConsentError } = useLegalConsent()

  const status = useState<VoiceCallStatus>('voice-call:status', () => 'idle')
  const notice = useState<VoiceCallNotice | null>(
    'voice-call:notice',
    () => null,
  )
  const isMuted = useState<boolean>('voice-call:muted', () => false)
  const isStarting = useState<boolean>('voice-call:starting', () => false)
  const isSoundBlocked = useState<boolean>(
    'voice-call:is-sound-blocked',
    () => false,
  )
  const elapsedSeconds = useState<number>('voice-call:elapsed', () => 0)
  const cost = useState<number>('voice-call:cost', () => 0)
  const voiceName = useState<string>('voice-call:voice-name', () => '')
  const chatCosts = useState<Record<string, number>>(
    'voice-call:chat-costs',
    () => ({}),
  )

  const isActive = computed<boolean>(() => {
    return isStarting.value
      || (status.value !== 'idle' && status.value !== 'ended')
  })

  function hasSavedKey(keyProviderId: string): boolean {
    return savedKeyProviderIds.value?.includes(keyProviderId) ?? false
  }

  const model = computed<VoiceChatModel | null>(() => {
    return resolveVoiceChatModel(settings.value.model, hasSavedKey)
  })

  /** Voice chats work with some key, maybe not with the saved model. */
  const hasVoiceChatKey = computed<boolean>(() => {
    return VOICE_CHAT_ROUTE_IDS.some((route) => {
      return hasSavedKey(getVoiceChatKeyProviderId(route))
    })
  })

  const isAvailable = computed<boolean>(() => {
    return feature.value.active && savedKeyProviderIds.value !== null
  })

  function readLevel(): VoiceLevel {
    return active && !isMuted.value ? active.meter.read() : SILENT_LEVEL
  }

  function clearTimers(): void {
    clearTimeout(settleTimer)
    clearTimeout(pageChangeTimer)
    clearTimeout(hiddenTimer)
    clearInterval(usageTimer)
    clearInterval(clockTimer)
  }

  async function reportUsage(): Promise<void> {
    const reporting = active

    if (!reporting?.id) {
      return
    }

    try {
      const { endReason } = await $fetch(
        `${CALLS_URL}/${reporting.id}/usage`,
        { method: 'POST', body: reporting.usage },
      ) as VoiceCallUsageResponse

      if (endReason && active === reporting) {
        await end('provider')
      }
    } catch {
      return
    }
  }

  /** One request at a time, or two of them would send the same turns. */
  function flushTurns(owner: ActiveCall): Promise<boolean> {
    turnsFlush = turnsFlush
      .catch(() => false)
      .then(() => sendTurns(owner))

    return turnsFlush
  }

  /**
   * Saves the small talk that waits. Returns false when it has to be sent
   * again later. A refusal for good drops it: it is only small talk.
   */
  async function sendTurns(owner: ActiveCall): Promise<boolean> {
    const { id: callId, chatSlug } = owner

    if (!pendingTurns.length || !callId) {
      return true
    }

    if (!chatSlug || owner.isCreatingChat) {
      return false
    }

    const turns = pendingTurns.slice(0, VOICE_CHAT_MAX_TURNS_PER_REQUEST)

    try {
      await $fetch(`${CALLS_URL}/${callId}/turns`, {
        method: 'POST',
        body: { chatSlug, turns },
      })
    } catch (exception) {
      if (parseError(exception).status === 409) {
        return false
      }

      pendingTurns = pendingTurns.slice(turns.length)

      return pendingTurns.length === 0
    }

    pendingTurns = pendingTurns.slice(turns.length)

    if (chat?.slug === chatSlug) {
      chat.showTurns(turns)
    }

    return pendingTurns.length === 0
  }

  async function flushTurnsAfterEnd(ended: ActiveCall): Promise<void> {
    for (const delay of [0, ...TURN_RETRY_DELAYS_MS]) {
      await new Promise(resolve => setTimeout(resolve, delay))

      if (active || !ended.chatSlug || await flushTurns(ended)) {
        break
      }
    }

    if (!active) {
      pendingTurns = []
    }
  }

  /** The page of the running call. Another chat may be on the screen. */
  function getCallChat(): VoiceCallChat | null {
    return active && chat?.slug === active.chatSlug ? chat : null
  }

  function syncReply(): void {
    const reply = getCallChat()?.reply?.value

    clearTimeout(settleTimer)

    if (!active || !reply || !active.call.hasRunningAnswer()) {
      return
    }

    const { call } = active

    call.updateReply(reply.text)

    if (reply.phase === 'approval') {
      call.flushReply()
      call.requestApproval()

      return
    }

    if (reply.phase === 'running') {
      call.resumeReply()

      return
    }

    call.flushReply()
    settleTimer = setTimeout(() => {
      const settled = getCallChat()?.reply?.value

      if (settled?.phase === 'done') {
        call.finishReply()
      } else if (settled?.phase === 'failed') {
        call.failReply()
      }
    }, REPLY_SETTLE_MS)
  }

  /** The new page binds its chat only after it has loaded its data. */
  function waitForCreatedChat(asking: ActiveCall): Promise<boolean> {
    const opened = new Promise<boolean>((resolve) => {
      asking.onChatOpened = () => resolve(true)
    })

    return Promise.race([
      opened,
      new Promise<boolean>((resolve) => {
        setTimeout(() => resolve(false), CHAT_OPEN_TIMEOUT_MS)
      }),
    ])
  }

  async function ask(question: string): Promise<void> {
    const asking = active
    const callChat = getCallChat()

    if (!callChat || !asking?.id) {
      throw new Error('No chat is open')
    }

    if (callChat.slug) {
      await callChat.ask(question, asking.id)
      setTimeout(syncReply)

      return
    }

    pendingTurns = []
    asking.isCreatingChat = true

    try {
      const opened = waitForCreatedChat(asking)

      await callChat.ask(question, asking.id, (slug) => {
        asking.chatSlug = slug
      })

      if (!await opened) {
        if (active === asking) {
          end('page-closed')
        }

        throw new Error('The new chat did not open')
      }
    } finally {
      asking.isCreatingChat = false
      asking.onChatOpened = null
    }

    setTimeout(syncReply)
  }

  /** The browser wants a tap before it plays the voice: the next one does. */
  function playSoundAfterTap(speaker: HTMLAudioElement): void {
    isSoundBlocked.value = true
    window.addEventListener('pointerdown', async () => {
      if (active?.speaker !== speaker) {
        return
      }

      try {
        await speaker.play()
        isSoundBlocked.value = false
      } catch {
        playSoundAfterTap(speaker)
      }
    }, { once: true })
  }

  function releaseDevices(ended: ActiveCall): void {
    for (const track of ended.microphone.getTracks()) {
      track.stop()
    }

    ended.meter.stop()
    ended.audioContext.close().catch(() => {})
    releaseVoiceAudioSession()
    wakeLock.release()
  }

  function onEnd(ended: ActiveCall, reason: VoiceChatEndReason): void {
    if (active !== ended) {
      return
    }

    active = null
    ended.endReason = reason
    window.removeEventListener('pagehide', onPageHide)
    document.removeEventListener('visibilitychange', onVisibilityChange)
    questionMessageId = null
    clearTimers()
    releaseDevices(ended)
    status.value = 'idle'
    isMuted.value = false

    isStarting.value = false

    if (ended.id && reason !== 'hangup' && reason !== 'page-closed') {
      notice.value = { kind: 'ended', reason }
    }

    if (!ended.id) {
      return
    }

    reportEnd(ended, ended.id, reason)
    flushTurnsAfterEnd(ended)
  }

  async function reportEnd(
    ended: ActiveCall,
    callId: string,
    reason: VoiceChatEndReason,
  ): Promise<void> {
    try {
      const { chatCost } = await $fetch(`${CALLS_URL}/${callId}/end`, {
        method: 'POST',
        body: { ...ended.usage, reason: toEndReason(reason) },
        keepalive: true,
      }) as VoiceCallEndResponse
      const { chatSlug } = ended

      if (chatSlug) {
        chatCosts.value = { ...chatCosts.value, [chatSlug]: chatCost }
        nuxtApp.callHook('chat:context-changed')
      }
    } catch {
      return
    }
  }

  /**
   * What the calls of a chat cost: as the page loaded it, or more after a
   * call that ended since.
   */
  function getChatCost(chatSlug: string, loadedCost: number): number {
    return Math.max(loadedCost, chatCosts.value[chatSlug] ?? 0)
  }

  /** The page closes: nothing can be awaited, so the server hangs up. */
  function onPageHide(): void {
    if (active) {
      active.transport.close()
      onEnd(active, 'page-closed')
    }
  }

  /**
   * The app installed on an iPhone loses its microphone in the background,
   * and the provider bills a silent call like any other.
   */
  function onVisibilityChange(): void {
    clearTimeout(hiddenTimer)

    if (!active || !isIosInstalledApp()) {
      return
    }

    const isHidden = document.visibilityState === 'hidden'

    active.transport.setMuted(isHidden || isMuted.value)

    if (isHidden) {
      hiddenTimer = setTimeout(() => end('page-closed'), HIDDEN_APP_LIMIT_MS)
    }
  }

  function onUsage(usage: VoiceCallUsage): void {
    if (active) {
      active.usage = usage
    }
  }

  function startClock(price: VoiceChatPrice): void {
    const startedAt = Date.now()

    function tick(): void {
      const elapsed = Math.floor((Date.now() - startedAt) / 1_000)
      const standbySeconds = active?.usage.standbySeconds ?? 0

      elapsedSeconds.value = elapsed
      cost.value = computeVoiceCallCost(price, {
        activeSeconds: Math.max(0, elapsed - standbySeconds),
        standbySeconds,
        ...(active?.usage.tokens ? { tokens: active.usage.tokens } : {}),
      })
    }

    tick()
    clockTimer = setInterval(tick, 1_000)
    usageTimer = setInterval(reportUsage, USAGE_REPORT_INTERVAL_MS)
  }

  async function showStartError(exception: unknown): Promise<void> {
    if (exception instanceof VoiceInputPermissionError) {
      notice.value = { kind: exception.reason }

      return
    }

    if (await handleConsentError(exception)) {
      return
    }

    if (exception instanceof VoiceTransportError) {
      const isRefused = exception.code === 'refused'

      notice.value = {
        kind: 'failed',
        message: isRefused
          ? 'The voice service refused the voice chat'
          : 'The voice connection could not be opened',
        fix: isRefused
          ? 'Try again, or pick another voice chat model in Preferences.'
          : 'Check your network or VPN, then try again.',
        keyProvider: null,
      }

      return
    }

    const { message, fix, code } = parseError(exception)

    if (code === 'voice-chat-notice-required' && model.value) {
      notice.value = {
        kind: 'first-use',
        recipients: describeVoiceChatRecipients(model.value),
        dataNote: model.value.dataNote,
      }

      return
    }

    const isKeyProblem = KEY_PROBLEM_CODES.includes(code ?? '')

    notice.value = {
      kind: 'failed',
      message: message || 'The voice chat could not start',
      fix: fix ?? '',
      keyProvider: isKeyProblem && model.value
        ? getVoiceChatRoute(model.value)
        : null,
    }
  }

  /**
   * The browser may still ask for the microphone, or the notice is being
   * saved. The start sees that it was canceled and lets the devices go.
   */
  function cancelStart(): void {
    startAttempt += 1
    isStarting.value = false
    wakeLock.release()
  }

  function releaseCanceledStart(
    audioContext: AudioContext,
    microphone: MediaStream | null,
  ): void {
    audioContext.close().catch(() => {})

    for (const track of microphone?.getTracks() ?? []) {
      track.stop()
    }

    if (!isActive.value) {
      releaseVoiceAudioSession()
    }
  }

  /**
   * Must run straight from a tap: the browser lets sound start only then.
   * The microphone opens before the paid session is created, so a refused
   * permission costs nothing.
   */
  async function start(isNoticeAccepted: boolean = false): Promise<void> {
    if (isActive.value || active || !chat) {
      return
    }

    notice.value = null

    if (!isVoiceCallSupported()) {
      notice.value = { kind: 'unavailable' }

      return
    }

    const voiceModel = model.value

    const modelToPick = findVoiceChatModelToPick(
      settings.value.model,
      hasSavedKey,
    )

    if (modelToPick) {
      notice.value = {
        kind: 'pick-model',
        modelName: modelToPick.name,
        providerName: modelToPick.providerName,
      }

      return
    }

    if (!voiceModel) {
      const savedModel = findVoiceChatModel(settings.value.model ?? '')

      notice.value = {
        kind: 'no-key',
        model: savedModel && {
          route: getVoiceChatRoute(savedModel),
          providerName: savedModel.providerName,
        },
      }

      return
    }

    const route = getVoiceChatRoute(voiceModel)
    const isAcknowledged = isNoticeAccepted
      || settings.value.noticeAckProviders.includes(route)

    if (!isAcknowledged) {
      notice.value = {
        kind: 'first-use',
        recipients: describeVoiceChatRecipients(voiceModel),
        dataNote: voiceModel.dataNote,
      }

      return
    }

    startAttempt += 1

    const attempt = startAttempt
    const audioContext = new AudioContext()
    const speaker = new Audio()

    speaker.setAttribute('playsinline', '')
    speaker.autoplay = true
    audioContext.resume().catch(() => {})
    isStarting.value = true
    elapsedSeconds.value = 0
    cost.value = 0
    pendingTurns = []
    wakeLock.acquire()

    let microphone: MediaStream

    try {
      if (isNoticeAccepted) {
        await setVoiceChat({ noticeAckProviders: [route] })
      }

      if (attempt !== startAttempt) {
        releaseCanceledStart(audioContext, null)

        return
      }

      microphone = await openVoiceMicrophone()
    } catch (exception) {
      if (attempt !== startAttempt) {
        releaseCanceledStart(audioContext, null)

        return
      }

      isStarting.value = false
      audioContext.close().catch(() => {})
      wakeLock.release()
      await showStartError(exception)

      return
    }

    if (attempt !== startAttempt) {
      releaseCanceledStart(audioContext, microphone)

      return
    }

    await connect({
      route,
      modelId: voiceModel.id,
      microphone,
      audioContext,
      speaker,
    })
  }

  async function connect(input: {
    route: VoiceChatRouteId
    modelId: string
    microphone: MediaStream
    audioContext: AudioContext
    speaker: HTMLAudioElement
  }): Promise<void> {
    const { microphone, audioContext, speaker } = input
    const limits = { maxCallSeconds: 0, maxStandbySeconds: 0 }

    const call = createVoiceCall({
      limits,
      ask,
      stopReply: () => getCallChat()?.stop(),
      saveTurns: async (turns) => {
        pendingTurns.push(...turns.map(toSavedTurn))
        await flushTurns(started)
      },
      readProgress: () => getCallChat()?.readProgress?.() ?? null,
      playHeardSound: () => playHeardSound(audioContext),
      onState: (state) => {
        status.value = state
      },
      onUsage,
      onEnd: reason => onEnd(started, reason),
    })
    const transport = createVoiceTransport(input.route, {
      microphone,
      speaker,
      audioContext,
      onEvent: (event) => {
        if (event.type === 'error' && event.code === 'playback-blocked') {
          playSoundAfterTap(speaker)
        }

        if (event.type === 'user-text' || event.type === 'question') {
          setSilenced(started, false)
        }

        if (started.isSilenced && event.type === 'voice-text') {
          return
        }

        call.onTransportEvent(event)
      },
    })
    const started: ActiveCall = {
      id: null,
      price: null,
      call,
      transport,
      microphone,
      speaker,
      audioContext,
      meter: createLevelMeter(audioContext, microphone),
      usage: { activeSeconds: 0, standbySeconds: 0 },
      isEnding: false,
      isSilenced: false,
      endReason: null,
      chatSlug: chat?.slug ?? null,
      isCreatingChat: false,
      onChatOpened: null,
    }

    active = started
    isSoundBlocked.value = false
    status.value = 'connecting'
    call.attach(transport)
    window.addEventListener('pagehide', onPageHide)
    document.addEventListener('visibilitychange', onVisibilityChange)

    for (const track of microphone.getAudioTracks()) {
      track.addEventListener('ended', () => call.end('error'))
    }

    try {
      await transport.connect(async (offer) => {
        const response = await $fetch(CALLS_URL, {
          method: 'POST',
          body: {
            chatSlug: started.chatSlug,
            model: input.modelId,
            transport: offer,
          },
        }) as VoiceCallStartResponse

        started.id = response.call.id

        if (started.endReason) {
          reportEnd(started, started.id, started.endReason)
        }

        started.price = response.price
        voiceName.value = response.call.voiceName
        Object.assign(limits, response.limits)

        return response.transport
      })
    } catch (exception) {
      isStarting.value = false
      await call.end('error')

      if (!started.isEnding) {
        await showStartError(exception)
      }

      return
    }

    isStarting.value = false

    if (started.price && active === started) {
      startClock(started.price)
    }
  }

  async function end(reason: VoiceChatEndReason = 'hangup'): Promise<void> {
    if (!active && isStarting.value) {
      cancelStart()

      return
    }

    if (!active || active.isEnding) {
      return
    }

    const { call, microphone } = active

    active.isEnding = true
    isStarting.value = false
    status.value = 'ended'

    for (const track of microphone.getTracks()) {
      track.stop()
    }

    await call.end(reason)
  }

  function setSilenced(started: ActiveCall, isSilenced: boolean): void {
    started.isSilenced = isSilenced
    started.speaker.muted = isSilenced
  }

  /**
   * The user has heard enough. The voice model may still say what it has
   * already got, or comment on the stop. Nothing of it is heard or saved
   * until the user speaks again.
   */
  function stopAnswer(): void {
    if (!active) {
      return
    }

    if (active.call.hasRunningAnswer()) {
      active.call.dropReply()
      getCallChat()?.stop()
    }

    setSilenced(active, true)
  }

  function toggleMute(): void {
    if (!active) {
      return
    }

    isMuted.value = !isMuted.value
    active.transport.setMuted(isMuted.value)
  }

  /**
   * The page of a chat offers itself to the call. Another chat ends a
   * running call: its microphone must never stay on out of sight.
   */
  function bindChat(nextChat: VoiceCallChat): () => void {
    clearTimeout(pageChangeTimer)

    const continued = active?.chatSlug === nextChat.slug ? active : null

    if (active && !continued) {
      end('page-closed')
    }

    if (!active && isStarting.value && chat?.slug !== nextChat.slug) {
      cancelStart()
    }

    if (continued?.isCreatingChat) {
      questionMessageId = nextChat.lastUserMessageId()
    }

    stopReplyWatch?.()
    chat = nextChat
    stopReplyWatch = nextChat.reply
      ? watch(nextChat.reply, syncReply)
      : null

    if (nextChat.slug) {
      continued?.onChatOpened?.()
    }

    return () => {
      if (chat !== nextChat) {
        return
      }

      stopReplyWatch?.()
      stopReplyWatch = null

      if (!active) {
        chat = null

        if (isStarting.value) {
          cancelStart()
        }

        return
      }

      pageChangeTimer = setTimeout(() => {
        if (chat === nextChat && !active?.isCreatingChat) {
          chat = null
          end('page-closed')
        }
      }, PAGE_CHANGE_GRACE_MS)
    }
  }

  /** The call a message was asked in, for the body of the send route. */
  function getCallIdOfMessage(messageId: string | undefined): string | null {
    return messageId && messageId === questionMessageId
      ? active?.id ?? null
      : null
  }

  return {
    isAvailable,
    hasVoiceChatKey,
    isActive,
    isStarting: readonly(isStarting),
    status: readonly(status),
    isMuted: readonly(isMuted),
    isSoundBlocked: readonly(isSoundBlocked),
    elapsedSeconds: readonly(elapsedSeconds),
    cost: readonly(cost),
    voiceName: readonly(voiceName),
    notice,
    model,
    readLevel,
    start,
    end,
    toggleMute,
    bindChat,
    getCallIdOfMessage,
    getChatCost,
    stopAnswer,
  }
}
