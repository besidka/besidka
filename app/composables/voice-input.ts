import { parseError } from 'evlog'
import { ulid } from 'ulid'
import type {
  VoiceInputTranscriptionResponse,
} from '#shared/types/voice-input.d'
import {
  VOICE_INPUT_FEATURE_KEY,
  VOICE_INPUT_MAX_CONTEXT_CHARACTERS,
  VOICE_INPUT_MAX_RECORDING_SECONDS,
  VOICE_INPUT_SILENCE_STOP_SECONDS,
  findTranscriptionModel,
  getReplacedVoiceInputModel,
  getReplacementUnlistedLanguages,
  getVoiceInputReplacement,
  getVoiceInputTransferProviderId,
} from '#shared/utils/voice-input'
import { TRANSFER_CONSENT_ERROR_CODE } from '#shared/utils/legal-consent'
import { isModelLegacy } from '#shared/utils/model-lifecycle'
import type {
  TranscriptionModelEntry,
  VoiceInputRouteId,
} from '#shared/utils/voice-input'
import { getProviders } from '#shared/utils/providers'
import type { TextSnapshot } from '~/composables/markdown-textarea'
import { isIosInAppBrowser } from '~/composables/ios-in-app-browser'
import {
  VoiceInputPermissionError,
  createVoiceInputAudioContext,
  isVoiceInputCaptureSupported,
  startVoiceInputCapture,
} from '~/utils/voice-input/capture'
import type { VoiceInputCaptureHandle } from '~/utils/voice-input/capture'
import { PhraseCutter } from '~/utils/voice-input/vad'
import type { VoiceInputFrame } from '~/utils/voice-input/vad'
import { encodePhraseWav } from '~/utils/voice-input/wav'
import { VoiceInputUploadQueue } from '~/utils/voice-input/upload-queue'
import type { VoiceInputPhraseJob } from '~/utils/voice-input/upload-queue'
import captureWorkletUrl from '~/utils/voice-input/capture-worklet.js?url'

export type VoiceInputStatus = 'idle' | 'requesting' | 'recording'
  | 'finalizing'

export type VoiceInputStartSource = 'button' | 'space'

export type VoiceInputStopReason = 'user' | 'hidden' | 'limit' | 'silence'
  | 'slow' | 'device' | 'length'

/**
 * Why dictation needs a model choice (BES-629): only gateway keys, several
 * keys and nothing saved, or a saved model that lost its key or was retired.
 */
export type VoiceInputChooseModelReason = 'gateway' | 'several' | 'unavailable'

export type VoiceInputNotice
  = | {
    kind: 'first-use'
    provider: VoiceInputRouteId
    providerName: string
    modelName: string
  }
  | {
    kind: 'model-replaced'
    /** The id to save, so the notice shows once. */
    modelId: string
    modelName: string
    replacedName: string
    /** Codes the user can lose with the new model. */
    unlistedLanguages: string[]
  }
  | { kind: 'denied' }
  | { kind: 'unavailable' }
  | { kind: 'failed', count: number, message: string }
  | { kind: 'interrupted', reason: VoiceInputStopReason }
  | { kind: 'no-key' }
  | {
    kind: 'choose-model'
    reason: VoiceInputChooseModelReason
    modelName?: string
    /** The route whose key a saved, still active model lost. */
    missingKeyRoute?: VoiceInputRouteId
  }
  | {
    kind: 'key-problem'
    provider: VoiceInputRouteId
    message: string
    fix: string
  }
  | { kind: 'busy' }
  | { kind: 'in-app-browser' }

export interface UseVoiceInputOptions {
  textarea: Ref<HTMLTextAreaElement | null | undefined>
  insertText: (text: string, snapshot?: TextSnapshot) => void
  maxLength: number
  isDesktop: boolean
}

const HOLD_SPACE_DELAY_MS = 350
const FINALIZE_TIMEOUT_MS = 30_000
const NO_TEXT_STOP_SECONDS = 10

const KEY_PROBLEM_MESSAGES: Record<string, (providerName: string) => string> = {
  'voice-input-key-scope': (providerName) => {
    return `Your ${providerName} key cannot use speech-to-text`
  },
  'voice-input-key-expired': (providerName) => {
    return `Your ${providerName} key has expired`
  },
  'voice-input-no-credits': (providerName) => {
    return `Your ${providerName} account is out of credits`
  },
  'voice-input-gateway-key': () => {
    return 'Your AI Gateway needs this provider\'s key'
  },
}
const LEADING_PUNCTUATION = /^[,.;:!?)\]}»”]/

/**
 * Dictation for one composer: microphone capture, phrase cutting, the
 * sequential upload queue and live insertion at the caret. Text lands
 * phrase by phrase while the user speaks; usage goes to the composer's
 * pending totals and rides on the next sent message. See
 * `docs/chats/voice-input.md`.
 */
export function useVoiceInput(options: UseVoiceInputOptions) {
  const feature = useFeature(VOICE_INPUT_FEATURE_KEY)
  const { voiceInput: settings, setVoiceInput } = useUserSetting()
  const {
    hasVoiceKey,
    hasDirectVoiceKey,
    isRouteKeyed,
    resolvedEntry,
  } = useVoiceInputKeys()
  const legalConsent = useLegalConsent()
  const composerUsage = useComposerVoiceInput()

  const status = shallowRef<VoiceInputStatus>('idle')
  const notice = shallowRef<VoiceInputNotice | null>(null)
  const announcement = shallowRef<string>('')
  const inFlight = shallowRef<number>(0)
  const isVoiceHeard = shallowRef<boolean>(false)
  const isSupported = shallowRef<boolean>(false)

  onMounted(() => {
    isSupported.value = isVoiceInputCaptureSupported()
  })

  const resolvedModel = computed<TranscriptionModelEntry | null>(() => {
    return resolvedEntry.value
  })

  function getMissingModelNotice(): VoiceInputNotice {
    if (!hasVoiceKey.value) {
      return { kind: 'no-key' }
    }

    const savedModelId = settings.value.model

    if (savedModelId) {
      const saved = findTranscriptionModel(
        getProviders().providers,
        savedModelId,
      )

      const isKeyMissing = !!saved
        && !isRouteKeyed(saved.route)
        && (!isModelLegacy(saved.model)
          || !!getVoiceInputReplacement(getProviders().providers, saved))

      return {
        kind: 'choose-model',
        reason: 'unavailable',
        modelName: saved?.model.name,
        ...(isKeyMissing ? { missingKeyRoute: saved.route } : {}),
      }
    }

    return {
      kind: 'choose-model',
      reason: hasDirectVoiceKey.value ? 'several' : 'gateway',
    }
  }

  /**
   * The notice before the first dictation on a model that took over from a
   * retired one (BES-641). With nothing saved, only a user who dictated on
   * this route before has something to lose.
   */
  function getReplacedModelNotice(
    entry: TranscriptionModelEntry,
  ): VoiceInputNotice | null {
    const { model, language, noticeAckProviders } = settings.value

    if (!model && !noticeAckProviders.includes(entry.route)) {
      return null
    }

    const replaced = getReplacedVoiceInputModel(
      getProviders().providers,
      model,
      entry,
    )

    if (!replaced) {
      return null
    }

    return {
      kind: 'model-replaced',
      modelId: entry.id,
      modelName: entry.model.name,
      replacedName: replaced.model.name,
      unlistedLanguages: getReplacementUnlistedLanguages(
        replaced.model,
        entry.model,
        language,
      ),
    }
  }

  /**
   * Saved with the first acknowledgement on a route. A user who starts after
   * the former default retired keeps the new model, so the notice about a
   * model they never used does not show.
   */
  function getNewDefaultPatch(): { model?: string } {
    const entry = resolvedModel.value

    if (!entry || settings.value.model) {
      return {}
    }

    return getReplacedVoiceInputModel(getProviders().providers, null, entry)
      ? { model: entry.id }
      : {}
  }

  const transferProviderId = computed(() => {
    return resolvedModel.value
      ? getVoiceInputTransferProviderId(resolvedModel.value)
      : null
  })

  watch(transferProviderId, (providerId) => {
    if (!import.meta.client || !providerId) {
      return
    }

    legalConsent.load()
  }, { immediate: true })

  const isAvailable = computed<boolean>(() => {
    return feature.value.active && isSupported.value && hasVoiceKey.value
  })

  const isActive = computed<boolean>(() => {
    return status.value !== 'idle'
  })

  const isHoldSpaceEnabled = computed<boolean>(() => {
    return options.isDesktop && settings.value.holdSpace !== false
  })

  let capture: VoiceInputCaptureHandle | null = null
  let cutter: PhraseCutter | null = null
  let sampleRate = 48_000
  let dictationId = ''
  let sequence = 0
  let anchor = 0
  let startAnchor = 0
  let lastValue = ''
  let hasUserEdit = false
  let dictatedText = ''
  let recordingSeconds = 0
  let level = 0
  let stopRequested = false
  let acceptResults = true
  let lastTextSeconds = 0
  let addedPhrases = 0

  const queue = new VoiceInputUploadQueue<VoiceInputTranscriptionResponse>({
    upload: uploadPhrase,
    onResult: onPhraseResult,
    onError: onPhraseError,
  })

  function readLevel(): { level: number, voice: boolean } {
    return { level, voice: isVoiceHeard.value }
  }

  function announce(text: string) {
    announcement.value = ''
    announcement.value = text
  }

  function dismissNotice() {
    if (notice.value?.kind === 'failed') {
      queue.dropFailed()
    }

    notice.value = null
  }

  function syncAnchor(element: HTMLTextAreaElement) {
    if (element.value === lastValue) {
      return
    }

    hasUserEdit = true

    const prefix = lastValue.slice(0, anchor)
    const suffix = lastValue.slice(anchor)

    if (element.value.startsWith(prefix)) {
      anchor = Math.min(anchor, element.value.length)
    } else if (element.value.endsWith(suffix)) {
      anchor = element.value.length - suffix.length
    } else {
      anchor = element.value.length
    }

    lastValue = element.value
  }

  function insertTranscript(text: string) {
    const element = options.textarea.value

    if (!element || !text) {
      return
    }

    syncAnchor(element)

    const before = element.value.slice(0, anchor)
    const after = element.value.slice(anchor)
    const needsLeadingSpace = before.length > 0
      && !/\s$/.test(before)
      && !LEADING_PUNCTUATION.test(text)
    const needsTrailingSpace = after.length > 0 && !/^\s/.test(after)
    const room = options.maxLength - element.value.length
      - (needsTrailingSpace ? 1 : 0)
    let piece = `${needsLeadingSpace ? ' ' : ''}${text}`

    if (piece.length > room) {
      piece = piece.slice(0, Math.max(0, room))
      requestStop('length')
    }

    if (!piece) {
      return
    }

    options.insertText(
      needsTrailingSpace ? `${piece} ` : piece,
      { start: anchor, end: anchor, value: element.value },
    )
    anchor += piece.length
    lastValue = element.value
    dictatedText = `${dictatedText} ${text}`.trim()
      .slice(-VOICE_INPUT_MAX_CONTEXT_CHARACTERS)
  }

  async function uploadPhrase(
    job: VoiceInputPhraseJob,
    signal: AbortSignal,
  ): Promise<VoiceInputTranscriptionResponse> {
    const form = new FormData()
    const language = settings.value.language

    form.append(
      'audio',
      new Blob([job.wav as BlobPart], { type: 'audio/wav' }),
      `phrase-${job.sequence}.wav`,
    )
    form.append('meta', JSON.stringify({
      dictationId,
      sequence: job.sequence,
      modelId: resolvedModel.value?.id,
      ...(language ? { language } : {}),
      ...(dictatedText ? { context: dictatedText } : {}),
    }))

    inFlight.value += 1

    try {
      return await $fetch('/api/v1/voice-input/transcriptions', {
        method: 'POST',
        body: form,
        signal,
      }) as VoiceInputTranscriptionResponse
    } finally {
      inFlight.value -= 1
    }
  }

  function onPhraseResult(
    _job: VoiceInputPhraseJob,
    response: VoiceInputTranscriptionResponse,
  ) {
    if (!acceptResults) {
      return
    }

    composerUsage.add(response.usage)

    if (!response.text) {
      stopIfNothingWasSaid()

      return
    }

    lastTextSeconds = recordingSeconds
    addedPhrases += 1
    insertTranscript(response.text)
  }

  function stopIfNothingWasSaid() {
    if (
      status.value !== 'recording'
      || isVoiceHeard.value
      || queue.waitingCount > 0
      || recordingSeconds - lastTextSeconds < NO_TEXT_STOP_SECONDS
    ) {
      return
    }

    requestStop('silence')
  }

  function onPhraseError(_job: VoiceInputPhraseJob, exception: unknown) {
    if (!acceptResults) {
      return
    }

    const parsedException = parseError(exception)
    const message = parsedException.message || 'Transcription failed'

    if (parsedException.code === TRANSFER_CONSENT_ERROR_CODE) {
      queue.dropFailed()
      requestStop('user')
      legalConsent.handleConsentError(exception)

      return
    }

    if (parsedException.status === 422) {
      queue.dropFailed()
      notice.value = parsedException.code === 'voice-input-no-model'
        ? getMissingModelNotice()
        : { kind: 'no-key' }
      requestStop('user')

      return
    }

    const keyProblem = parsedException.code
      ? KEY_PROBLEM_MESSAGES[parsedException.code]
      : undefined

    if (keyProblem) {
      const entry = resolvedModel.value
      const keyMessage = keyProblem(entry?.providerName ?? 'provider')

      queue.dropFailed()
      notice.value = {
        kind: 'key-problem',
        provider: entry?.route ?? 'openai',
        message: keyMessage,
        fix: parsedException.fix ?? '',
      }
      announce(keyMessage)
      requestStop('user')

      return
    }

    if (parsedException.status === 429 || parsedException.status === 403) {
      queue.dropFailed()
      useErrorMessage(message, parsedException.why)
      requestStop('user')

      return
    }

    notice.value = {
      kind: 'failed',
      count: queue.failed.length,
      message,
    }
    announce(message)
  }

  function retryFailed() {
    notice.value = null
    acceptResults = true
    queue.retryFailed()
  }

  function onFrame(frame: VoiceInputFrame) {
    if (!cutter || status.value !== 'recording') {
      return
    }

    const step = cutter.push(frame)

    level = step.level
    isVoiceHeard.value = step.voice
    recordingSeconds += frame.samples.length / sampleRate

    if (step.phrase) {
      enqueuePhrase(step.phrase)
    }

    if (recordingSeconds >= VOICE_INPUT_MAX_RECORDING_SECONDS) {
      requestStop('limit')
    } else if (step.secondsSinceVoice >= VOICE_INPUT_SILENCE_STOP_SECONDS) {
      requestStop('silence')
    }
  }

  function enqueuePhrase(samples: Float32Array) {
    const wav = encodePhraseWav(samples, sampleRate)

    if (!queue.enqueue({ sequence, wav })) {
      requestStop('slow')

      return
    }

    sequence += 1
  }

  function onVisibilityChange() {
    if (document.visibilityState === 'hidden') {
      requestStop('hidden')
    }
  }

  function onPageHide() {
    requestStop('hidden')
  }

  function addLifecycleListeners() {
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('pagehide', onPageHide)
  }

  function removeLifecycleListeners() {
    document.removeEventListener('visibilitychange', onVisibilityChange)
    window.removeEventListener('pagehide', onPageHide)
  }

  function requestStop(reason: VoiceInputStopReason) {
    if (stopRequested) {
      return
    }

    stopRequested = true
    stop(reason)
  }

  function resetSession() {
    const element = options.textarea.value

    dictationId = ulid().toLowerCase()
    sequence = 0
    recordingSeconds = 0
    level = 0
    dictatedText = ''
    hasUserEdit = false
    stopRequested = false
    acceptResults = true
    lastTextSeconds = 0
    addedPhrases = 0
    isVoiceHeard.value = false
    lastValue = element?.value ?? ''
    anchor = element ? element.selectionEnd : lastValue.length
    startAnchor = anchor
  }

  /**
   * Starts dictation. Call it straight from the tap or key handler: the
   * AudioContext is created synchronously so Safari lets it run.
   */
  async function start(
    source: VoiceInputStartSource = 'button',
    acknowledged: 'first-use' | 'model-replaced' | null = null,
  ) {
    if (status.value !== 'idle' || !isAvailable.value) {
      return
    }

    if (isIosInAppBrowser()) {
      notice.value = { kind: 'in-app-browser' }

      return
    }

    const entry = resolvedModel.value

    if (!entry) {
      notice.value = getMissingModelNotice()

      return
    }

    const consentProviderId = getVoiceInputTransferProviderId(entry)

    if (consentProviderId && !legalConsent.state.value) {
      await legalConsent.load()
    }

    if (!legalConsent.isVoiceTransferGranted(consentProviderId)) {
      requestVoiceTransferConsent(entry, consentProviderId!)

      return
    }

    if (
      !acknowledged
      && !settings.value.noticeAckProviders.includes(entry.route)
    ) {
      notice.value = {
        kind: 'first-use',
        provider: entry.route,
        providerName: entry.providerName,
        modelName: entry.model.name,
      }

      return
    }

    const replacedModelNotice = acknowledged === 'model-replaced'
      ? null
      : getReplacedModelNotice(entry)

    if (replacedModelNotice) {
      notice.value = replacedModelNotice

      return
    }

    notice.value = null

    const context = createVoiceInputAudioContext()

    status.value = 'requesting'
    resetSession()
    sampleRate = context.sampleRate
    cutter = new PhraseCutter(sampleRate)

    try {
      capture = await startVoiceInputCapture(context, {
        workletUrl: captureWorkletUrl,
        onFrame,
        onEnd: () => {
          requestStop('device')
        },
      })
    } catch (exception) {
      status.value = 'idle'
      cutter = null

      if (exception instanceof VoiceInputPermissionError) {
        notice.value = { kind: exception.reason }
        announce(exception.message)

        return
      }

      const parsedException = parseError(exception)

      useErrorMessage(
        parsedException.message || 'Could not start the microphone',
        parsedException.why,
      )

      return
    }

    if (stopRequested) {
      await capture.stop()
      capture = null
      status.value = 'idle'

      return
    }

    sampleRate = capture.sampleRate
    status.value = 'recording'
    addLifecycleListeners()
    announce(source === 'space'
      ? 'Recording started. Release Space to stop'
      : 'Recording started')
  }

  /**
   * Opens the voice wording of the transfer dialog for DeepSeek or Qwen
   * (BES-608). The dialog replaces the first-use notice, so a given consent
   * also saves the acknowledgement. Recording starts on the next tap,
   * because the microphone needs a fresh gesture after the dialog.
   */
  async function requestVoiceTransferConsent(
    entry: TranscriptionModelEntry,
    providerId: NonNullable<ReturnType<typeof getVoiceInputTransferProviderId>>,
  ) {
    const isGranted = await legalConsent.openTransferModal({
      providerId,
      context: 'voice',
    })

    if (!isGranted) {
      return
    }

    if (!settings.value.noticeAckProviders.includes(entry.route)) {
      setVoiceInput({
        noticeAckProviders: [entry.route],
        ...getNewDefaultPatch(),
      })
    }

    announce('Consent saved. Tap the microphone to start')
    useSuccessMessage('Consent saved', 'Tap the microphone to start.')
  }

  /**
   * The Start button of the first-use notice and the Continue button of the
   * replaced model notice: saves the acknowledgement or the new model and
   * starts in the same tap, which is the gesture the microphone needs.
   */
  async function acknowledgeAndStart() {
    const current = notice.value

    if (current?.kind === 'model-replaced') {
      const started = start('button', 'model-replaced')

      setVoiceInput({ model: current.modelId })
      await started

      return
    }

    if (current?.kind !== 'first-use') {
      return
    }

    const patch = {
      noticeAckProviders: [current.provider],
      ...getNewDefaultPatch(),
    }
    const started = start('button', 'first-use')

    setVoiceInput(patch)
    await started
  }

  /**
   * Stops capture, sends the last phrase and waits for the queue. The
   * main button shows a spinner meanwhile, so Send never appears under the
   * finger before the text is in.
   */
  async function stop(reason: VoiceInputStopReason = 'user') {
    if (status.value === 'idle' || status.value === 'finalizing') {
      stopRequested = true

      return
    }

    stopRequested = true

    if (status.value === 'requesting') {
      return
    }

    status.value = 'finalizing'
    removeLifecycleListeners()

    const pending = cutter?.flush()

    if (pending) {
      enqueuePhrase(pending)
    }

    isVoiceHeard.value = false
    level = 0
    await capture?.stop()
    capture = null
    cutter = null
    await settleQueue()
    status.value = 'idle'
    announce(addedPhrases > 0
      ? 'Recording stopped. Dictated text added'
      : 'Recording stopped')

    if (reason === 'user' || notice.value?.kind === 'interrupted') {
      return
    }

    if (reason === 'silence') {
      if (settings.value.silenceNoticeSeen) {
        return
      }

      setVoiceInput({ silenceNoticeSeen: true })
    }

    notice.value = { kind: 'interrupted', reason }
  }

  /**
   * Waits for the phrases still in the queue. When they take longer than
   * the server allows the provider, the upload in flight is aborted and any
   * late answer is ignored, so text and cost never land after the send in
   * the next message (review B2).
   */
  async function settleQueue() {
    await queue.idle(FINALIZE_TIMEOUT_MS)

    if (queue.pendingCount === 0) {
      return
    }

    acceptResults = false
    queue.clear()
    notice.value = { kind: 'interrupted', reason: 'slow' }
  }

  /**
   * Esc: drops what is still waiting and, when the user did not edit the
   * text meanwhile, removes everything this recording added.
   */
  async function cancel() {
    if (status.value === 'idle') {
      return
    }

    stopRequested = true
    acceptResults = false
    removeLifecycleListeners()
    queue.clear()
    await capture?.stop()
    capture = null
    cutter = null
    isVoiceHeard.value = false
    level = 0

    const element = options.textarea.value

    if (element && !hasUserEdit && element.value === lastValue) {
      const end = Math.min(anchor, element.value.length)

      if (end > startAnchor) {
        options.insertText('', {
          start: startAnchor,
          end,
          value: element.value,
        })
      }
    }

    status.value = 'idle'
    announce('Recording canceled')
  }

  /** Waits for a running dictation to finish, for a send or a prefill. */
  async function finalize() {
    if (status.value === 'idle') {
      return
    }

    if (status.value === 'finalizing') {
      await settleQueue()

      return
    }

    await stop('user')
  }

  let holdTimer: ReturnType<typeof setTimeout> | null = null
  let isHoldingSpace = false
  let isSpaceDown = false
  let typedSpace: { position: number, value: string } | null = null

  function canStartWithSpace(event: KeyboardEvent): boolean {
    const element = options.textarea.value

    if (
      !isHoldSpaceEnabled.value
      || !isAvailable.value
      || status.value !== 'idle'
      || !element
      || document.activeElement !== element
      || event.repeat
      || event.shiftKey
      || event.ctrlKey
      || event.metaKey
      || event.altKey
      || event.isComposing
    ) {
      return false
    }

    return element.selectionStart === element.selectionEnd
  }

  function cancelHold() {
    if (holdTimer) {
      clearTimeout(holdTimer)
      holdTimer = null
    }

    typedSpace = null
  }

  /**
   * Removes the one space this key press typed before the hold was
   * recognized, if the text around it is still exactly as it was.
   */
  function removeTypedSpace() {
    const element = options.textarea.value
    const typed = typedSpace

    typedSpace = null

    if (!element || !typed) {
      return
    }

    const expected = `${typed.value.slice(0, typed.position)} `
      + typed.value.slice(typed.position)

    if (element.value !== expected) {
      return
    }

    options.insertText('', {
      start: typed.position,
      end: typed.position + 1,
      value: element.value,
    })
  }

  function onSpaceKeyup(event: KeyboardEvent) {
    if (event.key !== ' ') {
      return
    }

    window.removeEventListener('keyup', onSpaceKeyup)
    isSpaceDown = false

    if (holdTimer) {
      cancelHold()

      return
    }

    if (isHoldingSpace) {
      isHoldingSpace = false
      stop('user')
    }
  }

  /**
   * Hold Space to talk: called first in the textarea's keydown handler.
   * The press types its space at once, like any other key, so normal
   * typing never waits. Held for 350 ms, it starts a recording that lasts
   * while the key is held, removes the space it typed, and swallows the
   * key's auto-repeat. Any other key before that ends the hold, so fast
   * typing with overlapping keys keeps its order. Off on touch screens,
   * where keyboards send no reliable Space key events (autocomplete and
   * swipe typing insert text directly).
   */
  function onTextareaKeydown(event: KeyboardEvent): boolean {
    if (event.key !== ' ') {
      if (holdTimer) {
        cancelHold()
      }

      return false
    }

    if (isSpaceDown || (event.repeat && status.value !== 'idle')) {
      event.preventDefault()

      return true
    }

    if (!canStartWithSpace(event)) {
      return false
    }

    const element = options.textarea.value as HTMLTextAreaElement

    isSpaceDown = true
    typedSpace = {
      position: element.selectionStart,
      value: element.value,
    }
    window.addEventListener('keyup', onSpaceKeyup)
    holdTimer = setTimeout(() => {
      holdTimer = null
      isHoldingSpace = true
      removeTypedSpace()
      start('space')
    }, HOLD_SPACE_DELAY_MS)

    return false
  }

  function onTextareaBlur() {
    cancelHold()
    window.removeEventListener('keyup', onSpaceKeyup)
    isSpaceDown = false

    if (isHoldingSpace) {
      isHoldingSpace = false
      stop('user')
    }
  }

  onBeforeUnmount(() => {
    onTextareaBlur()
    removeLifecycleListeners()
    queue.clear()
    capture?.stop()
    capture = null
  })

  return {
    status,
    notice,
    announcement,
    inFlight,
    isVoiceHeard,
    isAvailable,
    isActive,
    isHoldSpaceEnabled,
    resolvedModel,
    readLevel,
    start,
    stop,
    cancel,
    finalize,
    acknowledgeAndStart,
    retryFailed,
    dismissNotice,
    onTextareaKeydown,
    onTextareaBlur,
  }
}
