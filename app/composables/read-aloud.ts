import { parseError } from 'evlog'
import type {
  MessageReadAloud,
  ReadAloudModel,
} from '#shared/types/read-aloud.d'
import { isTransferConsentProviderId } from '#shared/utils/legal-consent'
import {
  describeReadAloudPrice,
  describeReadAloudRecipients,
  DEVICE_VOICE_ID,
  findReadAloudModel,
  getReadAloudPieces,
  getReadAloudRecipientId,
  READ_ALOUD_FEATURE_KEY,
  resolveReadAloudModel,
  resolveReadAloudVoice,
} from '#shared/utils/read-aloud'
import {
  addReadAloudUsage,
  sumReadAloudCost,
} from '#shared/utils/read-aloud-usage'
import type {
  ReadAloudNotice,
  ReadAloudRequest,
  ReadAloudStatus,
} from '~/types/read-aloud'
import {
  findDeviceVoice,
  isDeviceVoiceSupported,
  speakWithDevice,
  stopDeviceVoice,
  warmUpDeviceVoices,
} from '~/utils/read-aloud/device-voice'
import { detectSpeechLanguage } from '~/utils/read-aloud/language'
import { fetchReadAloudSpeech } from '~/utils/read-aloud/request'
import type { ReadAloudSpeech } from '~/utils/read-aloud/request'
import type { ComputedRef } from 'vue'

/** 10 ms of silence: playing it in the press lets the page play the rest. */
const SILENCE = 'data:audio/wav;base64,UklGRnQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YVAAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA=='

const KEY_PROBLEM_CODES = [
  'read-aloud-no-credits',
  'read-aloud-key-expired',
  'read-aloud-key-refused',
]

interface Reading {
  request: ReadAloudRequest
  pieces: string[]
  model: ReadAloudModel | null
  deviceVoice: SpeechSynthesisVoice | null
  piece: number
  abort: AbortController
}

/**
 * One reading per tab. It lives outside of the components, because the menu
 * that starts it closes at once.
 */
let reading: Reading | null = null
/** What a notice starts again when the user agrees. */
let waitingRequest: ReadAloudRequest | null = null
/** Each message box tells whether dictation or a voice chat runs in it. */
const microphones = new Set<ComputedRef<boolean>>()
let speaker: HTMLAudioElement | null = null
/** Sounds of the last reply, so hearing it again is free. */
let sounds = new Map<string, Promise<ReadAloudSpeech>>()
let soundsMessageId: string | null = null

function dropSounds(): void {
  for (const sound of sounds.values()) {
    sound.then(({ url }) => URL.revokeObjectURL(url), () => {})
  }

  sounds = new Map()
  soundsMessageId = null
}

function getSpeaker(): HTMLAudioElement {
  speaker ??= new Audio()

  return speaker
}

export function useReadAloud() {
  const feature = useFeature(READ_ALOUD_FEATURE_KEY)
  const { savedKeyProviderIds } = useUserKeys()
  const {
    readAloud: settings,
    voiceInput: voiceInputSettings,
    setReadAloud,
  } = useUserSetting()
  const legalConsent = useLegalConsent()

  const status = useState<ReadAloudStatus>('read-aloud:status', () => 'idle')
  const notice = useState<ReadAloudNotice | null>(
    'read-aloud:notice',
    () => null,
  )
  const messageId = useState<string | null>(
    'read-aloud:message-id',
    () => null,
  )
  const piece = useState<number>('read-aloud:piece', () => 0)
  const pieceCount = useState<number>('read-aloud:piece-count', () => 0)
  const cost = useState<number>('read-aloud:cost', () => 0)
  const voiceName = useState<string>('read-aloud:voice-name', () => '')
  /** What was read in this tab, which the loaded chat does not know yet. */
  const records = useState<Record<string, MessageReadAloud>>(
    'read-aloud:records',
    () => ({}),
  )

  const isActive = computed<boolean>(() => status.value !== 'idle')

  const isAvailable = computed<boolean>(() => {
    return feature.value.active && savedKeyProviderIds.value !== null
  })

  const { defaultModels } = useDefaultModels()

  const model = computed<ReadAloudModel | null>(() => {
    return resolveReadAloudModel(settings.value.model, (keyProviderId) => {
      return savedKeyProviderIds.value?.includes(keyProviderId) ?? false
    }, defaultModels.value['read-aloud'])
  })

  function isMicrophoneOn(): boolean {
    return [...microphones].some(isOn => isOn.value)
  }

  function isReadingMessage(id: string | null): boolean {
    return isActive.value && messageId.value === id
  }

  function setMediaSession(isOn: boolean): void {
    if (!('mediaSession' in navigator)) {
      return
    }

    const { mediaSession } = navigator

    if (isOn) {
      mediaSession.metadata = new MediaMetadata({
        title: 'Reply',
        artist: 'Besidka',
      })
    }

    mediaSession.setActionHandler('play', isOn ? resume : null)
    mediaSession.setActionHandler('pause', isOn ? pause : null)
    mediaSession.setActionHandler('stop', isOn ? stop : null)
  }

  function stop(): void {
    reading?.abort.abort()
    reading = null
    stopDeviceVoice()

    if (speaker) {
      speaker.pause()
      speaker.onended = null
      speaker.onpause = null
      speaker.onplay = null
      speaker.onerror = null
      setMediaSession(false)
    }

    status.value = 'idle'
    messageId.value = null
  }

  function fail(next: ReadAloudNotice): void {
    stop()
    notice.value = next
  }

  function recordUsage(current: Reading, sound: ReadAloudSpeech): void {
    if (!sound.usage) {
      return
    }

    const id = current.request.messageId

    cost.value += sound.usage.cost
    records.value = {
      ...records.value,
      [id]: addReadAloudUsage(records.value[id], sound.usage),
    }
  }

  function getSoundKey(current: Reading, index: number): string {
    const speechModel = current.model!
    const voice = resolveReadAloudVoice(speechModel, settings.value)

    return [speechModel.id, voice.id, index, current.pieces[index]].join('|')
  }

  /** The user has picked another model since this one was asked to read. */
  function isModelReplaced(current: Reading): boolean {
    return model.value?.id !== current.model?.id
  }

  function loadPiece(
    current: Reading,
    index: number,
  ): Promise<ReadAloudSpeech> {
    const { model: speechModel, request } = current
    const key = getSoundKey(current, index)
    const saved = sounds.get(key)

    if (saved) {
      return saved
    }

    const loading = fetchReadAloudSpeech({
      chatSlug: request.chatSlug,
      messageId: request.messageId,
      piece: index,
      model: speechModel!.id,
    }, current.abort.signal)

    sounds.set(key, loading)
    loading.then(
      sound => recordUsage(current, sound),
      () => sounds.delete(key),
    )

    return loading
  }

  async function showFailure(
    current: Reading,
    exception: unknown,
  ): Promise<void> {
    if (reading !== current) {
      return
    }

    if (isModelReplaced(current)) {
      await restart(current)

      return
    }

    stop()

    if (await legalConsent.handleConsentError(exception)) {
      return
    }

    const parsedException = parseError(exception)

    fail({
      kind: 'failed',
      message: parsedException.message || 'The voice could not read this reply',
      fix: parsedException.fix ?? 'Try again in a moment.',
      keyRoute: KEY_PROBLEM_CODES.includes(parsedException.code ?? '')
        ? current.model?.route ?? null
        : null,
    })
  }

  async function playSound(current: Reading): Promise<void> {
    const audio = getSpeaker()

    status.value = 'loading'

    try {
      const sound = await loadPiece(current, current.piece)

      if (reading !== current) {
        return
      }

      pieceCount.value = sound.pieces
      audio.onended = () => playNext(current)
      audio.onplay = () => {
        status.value = 'playing'
      }
      audio.onpause = () => {
        if (reading === current && !audio.ended) {
          status.value = 'paused'
        }
      }
      audio.src = sound.url
      await audio.play()

      const isNextNeeded = current.piece + 1 < sound.pieces
        && reading === current
        && !isModelReplaced(current)

      if (isNextNeeded) {
        loadPiece(current, current.piece + 1).catch(() => {})
      }
    } catch (exception) {
      if ((exception as { name?: string }).name === 'NotAllowedError') {
        status.value = reading === current ? 'paused' : status.value

        return
      }

      await showFailure(current, exception)
    }
  }

  function speakPiece(current: Reading): void {
    speakWithDevice({
      voice: current.deviceVoice!,
      text: current.pieces[current.piece]!,
      onStart: () => {
        status.value = 'playing'
      },
      onEnd: () => playNext(current),
      onError: () => fail({
        kind: 'failed',
        message: 'The voice of this device stopped',
        fix: 'Try again, or pick another read aloud model in Preferences.',
        keyRoute: null,
      }),
    })
  }

  function playPiece(current: Reading): void {
    piece.value = current.piece

    if (current.model) {
      playSound(current)
    } else {
      speakPiece(current)
    }
  }

  function playNext(current: Reading): void {
    if (reading !== current) {
      return
    }

    if (current.piece + 1 >= pieceCount.value) {
      stop()

      return
    }

    current.piece += 1

    const isLoaded = current.model
      && sounds.has(getSoundKey(current, current.piece))

    if (isModelReplaced(current) && !isLoaded) {
      restart(current)

      return
    }

    playPiece(current)
  }

  /** Goes on from the same part with the model that is picked now. */
  async function restart(current: Reading): Promise<void> {
    const { request, piece: fromPiece } = current

    stop()
    await start({ ...request, fromPiece })
  }

  function open(
    request: ReadAloudRequest,
    pieces: string[],
    voice: Pick<Reading, 'model' | 'deviceVoice'>,
  ): void {
    if (isMicrophoneOn()) {
      notice.value = { kind: 'microphone-on' }

      return
    }

    const fromPiece = Math.min(request.fromPiece ?? 0, pieces.length - 1)

    if (soundsMessageId !== request.messageId) {
      dropSounds()
      soundsMessageId = request.messageId
    }

    if (
      sumReadAloudCost(request.saved)
      > sumReadAloudCost(records.value[request.messageId])
    ) {
      records.value = {
        ...records.value,
        [request.messageId]: request.saved!,
      }
    }

    reading = {
      request,
      pieces,
      ...voice,
      piece: fromPiece,
      abort: new AbortController(),
    }
    status.value = 'loading'
    messageId.value = request.messageId
    pieceCount.value = pieces.length
    cost.value = fromPiece ? cost.value : 0
    voiceName.value = voice.model
      ? resolveReadAloudVoice(voice.model, settings.value).name
      : 'Device voice'

    if (voice.model) {
      setMediaSession(true)
    }

    playPiece(reading)
  }

  function startOnDevice(request: ReadAloudRequest, pieces: string[]): void {
    const language = detectSpeechLanguage(pieces.join(' '), [
      ...(voiceInputSettings.value.language
        ? [voiceInputSettings.value.language]
        : []),
      ...navigator.languages,
    ])
    const deviceVoice = findDeviceVoice(language)

    if (!deviceVoice) {
      notice.value = { kind: 'no-device-voice' }

      return
    }

    open(request, pieces, { model: null, deviceVoice })
  }

  /** Must run inside the press: the browser unlocks the sound only there. */
  function unlockSpeaker(): void {
    const audio = getSpeaker()

    audio.src = SILENCE
    audio.play().catch(() => {})
  }

  async function startWithModel(
    speechModel: ReadAloudModel,
    request: ReadAloudRequest,
    pieces: string[],
  ): Promise<void> {
    unlockSpeaker()

    const consentProviderId = isTransferConsentProviderId(speechModel.route)
      ? speechModel.route
      : null

    if (
      consentProviderId
      && !await legalConsent.ensureSendConsent(consentProviderId)
    ) {
      return
    }

    open(request, pieces, { model: speechModel, deviceVoice: null })
  }

  /** Reads a reply from its start. Pressed again on the same one, it stops. */
  async function start(request: ReadAloudRequest): Promise<void> {
    const isSameMessage = isReadingMessage(request.messageId)

    stop()
    notice.value = null

    if (isSameMessage) {
      return
    }

    if (isMicrophoneOn()) {
      notice.value = { kind: 'microphone-on' }

      return
    }

    const pieces = getReadAloudPieces(request.parts)

    if (!pieces.length) {
      notice.value = { kind: 'nothing-to-read' }

      return
    }

    const savedModel = findReadAloudModel(settings.value.model ?? '')

    waitingRequest = request

    if (!model.value && savedModel) {
      notice.value = {
        kind: 'no-key',
        providerName: savedModel.providerName,
        route: savedModel.route,
      }

      return
    }

    if (!model.value) {
      startOnDevice(request, pieces)

      return
    }

    if (!settings.value.noticeAckRecipients
      .includes(getReadAloudRecipientId(model.value))) {
      notice.value = {
        kind: 'first-use',
        modelId: model.value.id,
        recipientId: getReadAloudRecipientId(model.value),
        recipients: describeReadAloudRecipients(model.value),
        keyProviderId: getReadAloudKeyProviderId(model.value.route),
        price: describeReadAloudPrice(model.value),
        dataNote: model.value.dataNote,
      }

      return
    }

    await startWithModel(model.value, request, pieces)
  }

  /**
   * The user read the notice about the provider and agreed. The notice stays
   * open while another model is picked: then nothing is accepted, and the
   * start shows the notice of that model.
   */
  async function acknowledge(): Promise<void> {
    if (notice.value?.kind !== 'first-use' || !waitingRequest) {
      return
    }

    const { modelId, recipientId } = notice.value

    if (modelId !== model.value?.id) {
      await start(waitingRequest)

      return
    }

    unlockSpeaker()

    if (await setReadAloud({ noticeAckRecipients: [recipientId] })) {
      await start(waitingRequest)
    }
  }

  /** Reads with the voice of the device from now on. */
  function switchToDevice(): void {
    const request = waitingRequest

    setReadAloud({ model: DEVICE_VOICE_ID })

    if (request) {
      notice.value = null
      startOnDevice(request, getReadAloudPieces(request.parts))
    }
  }

  function pause(): void {
    if (!reading || status.value !== 'playing') {
      return
    }

    if (reading.model) {
      speaker?.pause()
    } else {
      window.speechSynthesis.pause()
      status.value = 'paused'
    }
  }

  function resume(): void {
    if (!reading || status.value !== 'paused') {
      return
    }

    if (reading.model) {
      speaker?.play().catch(() => {})
    } else {
      window.speechSynthesis.resume()
      status.value = 'playing'
    }
  }

  /** A microphone would hear the voice, so only one of them runs. */
  function bindMicrophone(isOn: ComputedRef<boolean>): void {
    microphones.add(isOn)
    onScopeDispose(() => microphones.delete(isOn))
    watch(isOn, (isRecording) => {
      if (isRecording) {
        stop()
      } else if (notice.value?.kind === 'microphone-on') {
        notice.value = null
      }
    })
  }

  function dismissNotice(): void {
    notice.value = null
    waitingRequest = null
  }

  /**
   * The messages with what this tab has read since the chat was loaded. A
   * chat that was loaded later already has it, so the larger record counts.
   */
  function withReadAloudCosts<T extends { id?: string, metadata?: unknown }>(
    messages: T[],
  ): T[] {
    return messages.map((message) => {
      const record = records.value[message.id ?? '']
      const metadata = message.metadata as
        | { readAloud?: MessageReadAloud }
        | undefined

      return record
        && sumReadAloudCost(record) > sumReadAloudCost(metadata?.readAloud)
        ? { ...message, metadata: { ...metadata, readAloud: record } }
        : message
    })
  }

  return {
    status,
    notice,
    piece,
    pieceCount,
    cost,
    voiceName,
    model,
    isActive,
    isAvailable,
    isDeviceVoiceSupported,
    warmUpDeviceVoices,
    isReadingMessage,
    withReadAloudCosts,
    start,
    stop,
    pause,
    resume,
    acknowledge,
    switchToDevice,
    dismissNotice,
    bindMicrophone,
  }
}
