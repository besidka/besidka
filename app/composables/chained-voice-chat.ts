import type { ReadAloudModel } from '#shared/types/read-aloud.d'
import type { VoiceInputTranscriptionResponse } from '#shared/types/voice-input.d'
import {
  describeReadAloudRecipients,
  DEVICE_VOICE_ID,
  findReadAloudModel,
  getReadAloudRecipientId,
  READ_ALOUD_FEATURE_KEY,
} from '#shared/utils/read-aloud'
import {
  CHAINED_VOICE_CHAT_ID,
  isChainedVoiceChatId,
} from '#shared/utils/voice-chat-chained'
import type { TranscriptionModelEntry } from '#shared/utils/voice-input'
import {
  getReplacedVoiceInputModel,
  getVoiceInputTransferProviderId,
  isVoiceInputGatewayRoute,
  VOICE_INPUT_FEATURE_KEY,
} from '#shared/utils/voice-input'
import { providerMeta } from '#shared/utils/provider-meta'
import { getProviders } from '#shared/utils/providers'
import { ulid } from 'ulid'
import type { VoiceCallNotice } from '~/types/voice-call'
import {
  findDeviceVoice,
  isDeviceVoiceMissing,
} from '~/utils/read-aloud/device-voice'
import { detectSpeechLanguage } from '~/utils/read-aloud/language'
import { readSpeechUsage, requestSpeech } from '~/utils/read-aloud/request'
import type { ChainedVoiceServices } from '~/utils/voice-chat/chained'
import { getSpokenNotice } from '~/utils/voice-chat/spoken-notices'

/** One note instead of two, when Google gets both the voice and the text. */
const GEMINI_DATA_NOTE = 'On a free Gemini API key, Google may use your '
  + 'recording and the text to improve its products, and people may review '
  + 'them.'

/** The same name for one company in both halves. */
function getCompanyName(entry: TranscriptionModelEntry): string {
  return providerMeta[entry.route]?.shortLabel ?? entry.providerName
}

/** The user agreed that the voice goes to the model of the start only. */
function createModelChangedError(): Error {
  return Object.assign(new Error('The dictation model has changed'), {
    status: 409,
    data: {
      message: 'Your dictation model has changed',
      data: { fix: 'Start the voice chat again.' },
    },
  })
}

/**
 * The two halves of a voice chat without a live voice model (BES-704): the
 * dictation model and the read aloud model of the user, or the voice of the
 * device. They are the models that the user has already picked for dictation
 * and for reading aloud, so there is nothing else to set up.
 */
export function useChainedVoiceChat() {
  const dictationFeature = useFeature(VOICE_INPUT_FEATURE_KEY)
  const readAloudFeature = useFeature(READ_ALOUD_FEATURE_KEY)
  const { hasVoiceKey, resolvedEntry: dictationModel } = useVoiceInputKeys()
  const { model: speechModel } = useReadAloud()
  const {
    voiceChat: settings,
    voiceInput: dictationSettings,
    readAloud: readAloudSettings,
    setVoiceChat,
    setVoiceInput,
    setReadAloud,
  } = useUserSetting()
  const legalConsent = useLegalConsent()

  const isOffered = computed<boolean>(() => {
    return dictationFeature.value.active && readAloudFeature.value.active
  })

  const isPicked = computed<boolean>(() => {
    return isOffered.value && isChainedVoiceChatId(settings.value.model)
  })

  /** The picked read aloud model has no key now, so it does not speak. */
  const speechModelWithoutKey = computed<ReadAloudModel | null>(() => {
    return speechModel.value
      ? null
      : findReadAloudModel(readAloudSettings.value.model ?? '')
  })

  const isDeviceVoice = computed<boolean>(() => {
    return !speechModel.value && !speechModelWithoutKey.value
  })

  function listLanguages(): string[] {
    const { language } = dictationSettings.value

    return [...(language ? [language] : []), ...navigator.languages]
  }

  /** Which models the next call uses, for the settings and the picker. */
  const modelsText = computed<string>(() => {
    const entry = dictationModel.value
    const readAloudModel = speechModel.value ?? speechModelWithoutKey.value
    const dictation = entry
      ? `${entry.model.name} (${getCompanyName(entry)})`
      : 'no model picked yet'
    const speech = readAloudModel
      ? `${readAloudModel.name} (${readAloudModel.providerName})`
      : 'the voice of this device'

    return `Dictation: ${dictation}. Read aloud: ${speech}.`
  })

  /** What the user must do before a call can start. */
  function getSetupNotice(): VoiceCallNotice | null {
    if (!dictationModel.value) {
      return hasVoiceKey.value
        ? { kind: 'pick-dictation' }
        : { kind: 'no-key', model: null, isDictationKeyEnough: true }
    }

    if (speechModelWithoutKey.value) {
      const { route, providerName } = speechModelWithoutKey.value

      return { kind: 'no-speech-key', route, providerName }
    }

    return isDeviceVoice.value && isDeviceVoiceMissing(listLanguages())
      ? { kind: 'no-device-voice' }
      : null
  }

  function describeDictationRecipients(): string {
    const entry = dictationModel.value

    if (!entry) {
      return ''
    }

    return isVoiceInputGatewayRoute(entry.route)
      ? `${entry.providerName} and the provider behind the model`
      : getCompanyName(entry)
  }

  function describeDataUse(): string {
    const dictation = dictationModel.value
    const notes = [dictation?.model.dataNote, speechModel.value?.dataNote]
      .filter(note => note !== undefined)
    const isGoogleOnly = dictation?.route === 'google'
      && speechModel.value?.route === 'google'

    return isGoogleOnly && notes.length > 1
      ? GEMINI_DATA_NOTE
      : [...new Set(notes)].join(' ')
  }

  function getFirstUseNotice(): VoiceCallNotice {
    return {
      kind: 'first-use-chained',
      dictation: describeDictationRecipients(),
      speech: speechModel.value
        ? describeReadAloudRecipients(speechModel.value)
        : null,
      dataNote: describeDataUse(),
    }
  }

  /**
   * A voice chat has a notice of its own, also for a user who accepted the
   * ones of dictation and of reading aloud: those speak of no open microphone.
   */
  function isAcknowledged(): boolean {
    const { noticeAckProviders } = dictationSettings.value
    const { noticeAckRecipients } = readAloudSettings.value
    const isDictationKnown = !!dictationModel.value
      && noticeAckProviders.includes(dictationModel.value.route)
    const isSpeechKnown = !speechModel.value
      || noticeAckRecipients.includes(
        getReadAloudRecipientId(speechModel.value),
      )

    return settings.value.noticeAckProviders.includes('chained')
      && isDictationKnown
      && isSpeechKnown
  }

  /** Also saves the acknowledgements of dictation and of reading aloud. */
  async function acknowledge(): Promise<void> {
    const entry = dictationModel.value

    if (entry && !dictationSettings.value.noticeAckProviders
      .includes(entry.route)) {
      const isNewDefault = !dictationSettings.value.model
        && getReplacedVoiceInputModel(getProviders().providers, null, entry)

      await setVoiceInput({
        noticeAckProviders: [entry.route],
        ...(isNewDefault ? { model: entry.id } : {}),
      })
    }

    if (speechModel.value) {
      await setReadAloud({
        noticeAckRecipients: [getReadAloudRecipientId(speechModel.value)],
      })
    }

    await setVoiceChat({ noticeAckProviders: ['chained'] })
  }

  /** Only DeepSeek and Qwen need it, each for the voice and for the text. */
  function hasTransferConsents(): boolean {
    const entry = dictationModel.value

    return legalConsent.isVoiceTransferGranted(
      entry ? getVoiceInputTransferProviderId(entry) : null,
    ) && legalConsent.isTransferGranted(speechModel.value?.route)
  }

  /**
   * Opens the dialogs of the missing consents. A dialog uses up the press
   * that a microphone needs, so the call starts with the next one.
   */
  async function requestTransferConsents(): Promise<boolean> {
    await legalConsent.load()

    if (hasTransferConsents()) {
      return true
    }

    const entry = dictationModel.value
    const voiceProviderId = entry
      ? getVoiceInputTransferProviderId(entry)
      : null

    if (
      voiceProviderId
      && !legalConsent.isVoiceTransferGranted(voiceProviderId)
      && !await legalConsent.openTransferModal({
        providerId: voiceProviderId,
        context: 'voice',
      })
    ) {
      return false
    }

    return await legalConsent.ensureTransferConsent(
      speechModel.value?.route,
      'send',
    )
  }

  /** The requests of one call, with the models it starts with. */
  function createServices(
    getCallId: () => string | null,
  ): ChainedVoiceServices {
    const dictationId = ulid().toLowerCase()
    const { language } = dictationSettings.value
    const usedDictationId = dictationModel.value?.id
    const usedSpeechModel = speechModel.value

    return {
      isDeviceVoice: !usedSpeechModel,
      models: {
        dictationModel: usedDictationId,
        readAloudModel: usedSpeechModel?.id ?? DEVICE_VOICE_ID,
      },
      async transcribe({ wav, sequence }, signal) {
        if (dictationModel.value?.id !== usedDictationId) {
          throw createModelChangedError()
        }

        const form = new FormData()

        form.append(
          'audio',
          new Blob([wav as Uint8Array<ArrayBuffer>], { type: 'audio/wav' }),
          'phrase.wav',
        )
        form.append('meta', JSON.stringify({
          dictationId,
          sequence,
          language,
          voiceCallId: getCallId() ?? undefined,
          modelId: usedDictationId,
        }))

        const { text, usage } = await $fetch(
          '/api/v1/voice-input/transcriptions',
          { method: 'POST', body: form, signal },
        ) as VoiceInputTranscriptionResponse

        return { text, cost: usage.cost ?? 0 }
      },
      async synthesize(text, signal) {
        const response = await requestSpeech(
          `/api/v1/voice-chat/calls/${getCallId()}/speech`,
          { text, model: usedSpeechModel?.id },
          signal,
        )

        return {
          file: await response.arrayBuffer(),
          cost: readSpeechUsage(response.headers)?.cost ?? 0,
        }
      },
      findDeviceVoice: (text) => {
        return findDeviceVoice(detectSpeechLanguage(text, listLanguages()))
      },
      getNotice: (noticeId, question) => {
        return getSpokenNotice(
          noticeId,
          detectSpeechLanguage(question, listLanguages()),
        )
      },
    }
  }

  return {
    id: CHAINED_VOICE_CHAT_ID,
    isOffered,
    isPicked,
    isDeviceVoice,
    hasVoiceKey,
    dictationModel,
    speechModel,
    modelsText,
    getSetupNotice,
    getFirstUseNotice,
    isAcknowledged,
    acknowledge,
    hasTransferConsents,
    requestTransferConsents,
    createServices,
  }
}
