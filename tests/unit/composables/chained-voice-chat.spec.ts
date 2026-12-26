import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'
import {
  findReadAloudModel,
  resolveReadAloudSettings,
} from '#shared/utils/read-aloud'
import { resolveVoiceChatSettings } from '#shared/utils/voice-chat'
import { CHAINED_VOICE_CHAT_ID } from '#shared/utils/voice-chat-chained'
import type { TranscriptionModelEntry } from '#shared/utils/voice-input'
import {
  resolveVoiceInputModel,
  resolveVoiceInputSettings,
} from '#shared/utils/voice-input'
import { getProviders } from '#shared/utils/providers'
import { useChainedVoiceChat } from '~/composables/chained-voice-chat'

const mocks = vi.hoisted(() => ({
  activeFeatures: [] as string[],
  setVoiceChat: vi.fn(async () => true),
  setVoiceInput: vi.fn(async () => true),
  setReadAloud: vi.fn(async () => true),
  fetch: vi.fn(),
  requestSpeech: vi.fn(),
  isDeviceVoiceMissing: vi.fn(() => false),
  transferConsents: [] as string[],
  openTransferModal: vi.fn(async () => true),
  ensureTransferConsent: vi.fn(async () => true),
}))

const dictationModel = ref<TranscriptionModelEntry | null>(null)
const hasVoiceKey = ref<boolean>(true)
const speechModel = ref(findReadAloudModel('grok-tts'))
const settings = ref(resolveVoiceChatSettings(null))
const dictationSettings = ref(resolveVoiceInputSettings(null))
const readAloudSettings = ref(resolveReadAloudSettings(null))

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useFeature', () => {
  return (key: string) => computed(() => ({
    enabled: true,
    active: mocks.activeFeatures.includes(key),
    variant: null,
  }))
})
mockNuxtImport('useVoiceInputKeys', () => {
  return () => ({ hasVoiceKey, resolvedEntry: dictationModel })
})
mockNuxtImport('useReadAloud', () => {
  return () => ({ model: speechModel })
})
mockNuxtImport('useUserSetting', () => {
  return () => ({
    voiceChat: settings,
    voiceInput: dictationSettings,
    readAloud: readAloudSettings,
    setVoiceChat: mocks.setVoiceChat,
    setVoiceInput: mocks.setVoiceInput,
    setReadAloud: mocks.setReadAloud,
  })
})
mockNuxtImport('useLegalConsent', () => {
  function isGranted(providerId: string | null | undefined) {
    return !providerId
      || !['deepseek', 'qwen'].includes(providerId)
      || mocks.transferConsents.includes(providerId)
  }

  return () => ({
    load: async () => {},
    isVoiceTransferGranted: isGranted,
    isTransferGranted: isGranted,
    openTransferModal: mocks.openTransferModal,
    ensureTransferConsent: mocks.ensureTransferConsent,
  })
})
vi.mock('~/utils/read-aloud/device-voice', () => ({
  findDeviceVoice: (language: string) => ({ lang: language }),
  isDeviceVoiceMissing: mocks.isDeviceVoiceMissing,
}))
vi.mock('~/utils/read-aloud/request', async importActual => ({
  ...await importActual<typeof import('~/utils/read-aloud/request')>(),
  requestSpeech: mocks.requestSpeech,
}))

function findDictation(modelId: string): TranscriptionModelEntry {
  return resolveVoiceInputModel(getProviders().providers, modelId, () => true)!
}

describe('useChainedVoiceChat', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.activeFeatures = ['voice-input', 'read-aloud']
    mocks.transferConsents = []
    mocks.isDeviceVoiceMissing.mockReturnValue(false)
    hasVoiceKey.value = true
    dictationModel.value = findDictation('gpt-transcribe')
    speechModel.value = findReadAloudModel('grok-tts')
    settings.value = resolveVoiceChatSettings(null)
    dictationSettings.value = resolveVoiceInputSettings(null)
    readAloudSettings.value = resolveReadAloudSettings(null)
  })

  it('is offered only with both of its halves', () => {
    settings.value = resolveVoiceChatSettings({ model: CHAINED_VOICE_CHAT_ID })

    expect(useChainedVoiceChat().isPicked.value).toBe(true)

    for (const key of ['voice-input', 'read-aloud']) {
      mocks.activeFeatures = [key]

      expect(useChainedVoiceChat().isOffered.value).toBe(false)
      expect(useChainedVoiceChat().isPicked.value).toBe(false)
    }
  })

  it('names what is missing before a call', () => {
    const chained = useChainedVoiceChat()

    expect(chained.getSetupNotice()).toBeNull()

    dictationModel.value = null

    expect(chained.getSetupNotice()).toEqual({ kind: 'pick-dictation' })

    hasVoiceKey.value = false

    expect(chained.getSetupNotice()).toEqual({
      kind: 'no-key',
      model: null,
      isDictationKeyEnough: true,
    })
  })

  it('never moves to the device when the picked voice lost its key', () => {
    const chained = useChainedVoiceChat()

    speechModel.value = null
    readAloudSettings.value = resolveReadAloudSettings({ model: 'grok-tts' })

    expect(chained.isDeviceVoice.value).toBe(false)
    expect(chained.getSetupNotice()).toEqual({
      kind: 'no-speech-key',
      route: 'xai',
      providerName: 'xAI',
    })
  })

  it('needs an installed voice when the device speaks', () => {
    const chained = useChainedVoiceChat()

    speechModel.value = null

    expect(chained.isDeviceVoice.value).toBe(true)
    expect(chained.modelsText.value).toContain('the voice of this device')
    expect(chained.getFirstUseNotice()).toMatchObject({ speech: null })
    expect(chained.getSetupNotice()).toBeNull()

    mocks.isDeviceVoiceMissing.mockReturnValue(true)

    expect(chained.getSetupNotice()).toEqual({ kind: 'no-device-voice' })
  })

  it('says once what Google may do with data of a free key', () => {
    const chained = useChainedVoiceChat()

    dictationModel.value = findDictation('gemini-3.5-transcribe')

    expect(chained.getFirstUseNotice()).toMatchObject({
      dataNote: expect.stringContaining('may use your recording'),
    })

    speechModel.value = findReadAloudModel('gemini-3.8-flash-tts')

    const { dictation, speech, dataNote } = chained.getFirstUseNotice() as {
      dictation: string
      speech: string
      dataNote: string
    }

    expect([dictation, speech]).toEqual(['Google', 'Google'])

    expect(dataNote).toContain('your recording and the text')
    expect(dataNote.match(/free Gemini API key/g)).toHaveLength(1)
  })

  it('needs both companies to be accepted', async () => {
    const chained = useChainedVoiceChat()

    expect(chained.getFirstUseNotice()).toMatchObject({
      kind: 'first-use-chained',
      dictation: 'OpenAI',
      speech: 'xAI',
    })
    expect(chained.isAcknowledged()).toBe(false)

    dictationSettings.value = resolveVoiceInputSettings({
      noticeAckProviders: ['openai'],
    })

    expect(chained.isAcknowledged()).toBe(false)

    await chained.acknowledge()

    expect(mocks.setVoiceInput).not.toHaveBeenCalled()
    expect(mocks.setReadAloud)
      .toHaveBeenCalledWith({ noticeAckRecipients: ['xai'] })
    expect(mocks.setVoiceChat)
      .toHaveBeenCalledWith({ noticeAckProviders: ['chained'] })

    readAloudSettings.value = resolveReadAloudSettings({
      noticeAckRecipients: ['xai'],
    })

    expect(chained.isAcknowledged()).toBe(false)

    settings.value = resolveVoiceChatSettings({
      noticeAckProviders: ['chained'],
    })

    expect(chained.isAcknowledged()).toBe(true)

    speechModel.value = null
    readAloudSettings.value = resolveReadAloudSettings(null)

    expect(chained.isAcknowledged()).toBe(true)
  })

  it('asks for the transfer of the voice before that of the text', async () => {
    const chained = useChainedVoiceChat()

    expect(chained.hasTransferConsents()).toBe(true)
    expect(await chained.requestTransferConsents()).toBe(true)
    expect(mocks.openTransferModal).not.toHaveBeenCalled()

    dictationModel.value = findDictation('deepseek-asr')

    expect(chained.hasTransferConsents()).toBe(false)

    mocks.openTransferModal.mockResolvedValueOnce(false)

    expect(await chained.requestTransferConsents()).toBe(false)
    expect(mocks.openTransferModal)
      .toHaveBeenCalledWith({ providerId: 'deepseek', context: 'voice' })
    expect(mocks.ensureTransferConsent).not.toHaveBeenCalled()
    expect(await chained.requestTransferConsents()).toBe(true)
  })

  it('sends each request with the id of its call', async () => {
    mocks.fetch.mockResolvedValue({ text: 'Hello', usage: { cost: 0.002 } })
    mocks.requestSpeech.mockResolvedValue(new Response('sound', {
      headers: { 'X-Read-Aloud-Usage': JSON.stringify({ cost: 0.03 }) },
    }))

    const services = useChainedVoiceChat().createServices(() => 'call-1')
    const { signal } = new AbortController()

    expect(await services.transcribe({
      wav: new Uint8Array(4),
      sequence: 3,
    }, signal)).toEqual({ text: 'Hello', cost: 0.002 })

    const [url, { body }] = mocks.fetch.mock.calls[0]!

    expect(url).toBe('/api/v1/voice-input/transcriptions')
    expect(JSON.parse(body.get('meta')))
      .toMatchObject({
        voiceCallId: 'call-1',
        sequence: 3,
        modelId: 'gpt-transcribe',
      })

    const sound = await services.synthesize('Hi.', signal)

    expect(sound.cost).toBe(0.03)
    expect(sound.file.byteLength).toBe(5)
    expect(mocks.requestSpeech).toHaveBeenCalledWith(
      '/api/v1/voice-chat/calls/call-1/speech',
      { text: 'Hi.', model: 'grok-tts' },
      signal,
    )
  })

  it('sends no voice to a model that was picked during the call', async () => {
    const services = useChainedVoiceChat().createServices(() => 'call-1')

    dictationModel.value = findDictation('grok-voice-transcribe-2.0')

    await expect(services.transcribe({
      wav: new Uint8Array(4),
      sequence: 0,
    }, new AbortController().signal)).rejects.toMatchObject({ status: 409 })
    expect(mocks.fetch).not.toHaveBeenCalled()
  })
})
