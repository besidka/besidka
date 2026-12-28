import { describe, expect, it } from 'vitest'
import {
  clampVoiceCallSeconds,
  computeVoiceCallCost,
  describeVoiceChatPrice,
  describeVoiceChatRecipients,
  DEFAULT_VOICE_CHAT_SETTINGS,
  findVoiceChatModel,
  findVoiceChatModelToPick,
  isChainedVoiceChatNext,
  listVoiceChatVoices,
  mergeVoiceCallTokens,
  mergeVoiceChatSettings,
  resolveVoiceChatModel,
  resolveVoiceChatSettings,
  resolveVoiceChatVoice,
  VOICE_CHAT_PRESENTATIONS,
  voiceCallEndSchema,
  voiceCallStartSchema,
  voiceCallTurnsSchema,
  voiceChatSettingsPatchSchema,
} from '#shared/utils/voice-chat'
import {
  CHAINED_VOICE_CHAT_ID,
  chainedSpeechSchema,
} from '#shared/utils/voice-chat-chained'
import { VOICE_CHAT_MODELS } from '#shared/utils/voice-chat-models'

const model = findVoiceChatModel('gpt-live-1.2')!
const ULID_A = '01JFXA0000000000000000000A'
const ULID_B = '01JFXA0000000000000000000B'
const ULID_C = '01JFXA0000000000000000000C'

describe('voice chat catalog', () => {
  it('has one default model for each provider', () => {
    const defaults = VOICE_CHAT_MODELS.filter(entry => entry.default)
    const providers = new Set(defaults.map(entry => entry.provider))

    expect(defaults).toHaveLength(providers.size)
  })

  it('lists each voice once and a default under each presentation', () => {
    for (const entry of VOICE_CHAT_MODELS) {
      const voiceIds = entry.voices.map(voice => voice.id)

      expect(new Set(voiceIds).size).toBe(voiceIds.length)

      for (const presentation of VOICE_CHAT_PRESENTATIONS) {
        expect(entry.voices).toContainEqual(expect.objectContaining({
          id: entry.defaultVoices[presentation],
          presentation,
        }))
      }
    }
  })

  it('leaves out marin, whose presentation OpenAI does not state', () => {
    expect(model.voices.some(voice => voice.id === 'marin')).toBe(false)
  })

  it('offers voices of the chosen presentation only', () => {
    const feminine = listVoiceChatVoices('openai', 'feminine')
    const masculine = listVoiceChatVoices('openai', 'masculine')

    expect(feminine.length + masculine.length).toBe(model.voices.length)
    expect(feminine.every(voice => voice.presentation === 'feminine'))
      .toBe(true)
  })
})

describe('voice chat settings', () => {
  it('fills the defaults', () => {
    expect(resolveVoiceChatSettings(null)).toEqual(DEFAULT_VOICE_CHAT_SETTINGS)
    expect(resolveVoiceChatSettings({ presentation: 'masculine' })).toEqual({
      ...DEFAULT_VOICE_CHAT_SETTINGS,
      presentation: 'masculine',
    })
  })

  it('keeps the voice of the other presentation on a switch', () => {
    const first = mergeVoiceChatSettings(DEFAULT_VOICE_CHAT_SETTINGS, {
      voices: { openai: { feminine: 'willow' } },
    })
    const second = mergeVoiceChatSettings(first, {
      presentation: 'masculine',
      voices: { openai: { masculine: 'vesper' } },
    })

    expect(second.voices.openai).toEqual({
      feminine: 'willow',
      masculine: 'vesper',
    })
    expect(resolveVoiceChatVoice(model, second).id).toBe('vesper')
    expect(resolveVoiceChatVoice(model, {
      ...second,
      presentation: 'feminine',
    }).id).toBe('willow')
  })

  it('never drops an accepted notice', () => {
    const accepted = mergeVoiceChatSettings(DEFAULT_VOICE_CHAT_SETTINGS, {
      noticeAckProviders: ['openai'],
    })

    expect(mergeVoiceChatSettings(accepted, {
      noticeAckProviders: [],
    }).noticeAckProviders).toEqual(['openai'])
  })

  it('falls back to the default voice of the same presentation', () => {
    for (const saved of ['gone', 'gleam']) {
      expect(resolveVoiceChatVoice(model, {
        ...DEFAULT_VOICE_CHAT_SETTINGS,
        presentation: 'masculine',
        voices: { openai: { masculine: saved } },
      }).id).toBe('meridian')
    }
  })

  it('refuses unknown fields and providers', () => {
    expect(voiceChatSettingsPatchSchema.safeParse({ voice: 'gleam' }).success)
      .toBe(false)
    expect(voiceChatSettingsPatchSchema.safeParse({
      noticeAckProviders: ['someone'],
    }).success).toBe(false)
  })
})

describe('resolveVoiceChatModel', () => {
  it('uses the default model of a provider with a key', () => {
    expect(resolveVoiceChatModel(null, () => true)?.id).toBe('gpt-live-1.2')
    expect(resolveVoiceChatModel('gone', () => true)?.id).toBe('gpt-live-1.2')
  })

  it('uses the default of the site only when nothing is saved', () => {
    const grok = VOICE_CHAT_MODELS.find(model => model.provider === 'xai')!
    const gateway = VOICE_CHAT_MODELS.find(model => model.gateway)!

    expect(resolveVoiceChatModel(null, () => true, grok.id)).toBe(grok)
    expect(resolveVoiceChatModel('gpt-live-1.2', () => true, grok.id)?.id)
      .toBe('gpt-live-1.2')
    expect(resolveVoiceChatModel(null, key => key === 'openai', grok.id)?.id)
      .toBe('gpt-live-1.2')
    expect(resolveVoiceChatModel(null, () => true, gateway.id)?.id)
      .toBe('gpt-live-1.2')
  })

  it('returns nothing without a key', () => {
    expect(resolveVoiceChatModel(null, () => false)).toBeNull()
    expect(resolveVoiceChatModel('gpt-live-1.2', () => false)).toBeNull()
  })
})

describe('voice chats through a gateway', () => {
  const gatewayModel = findVoiceChatModel('vercel:openai/gpt-live-1.2')!

  it('uses a gateway only for the model picked under it', () => {
    const hasGatewayKey = (key: string) => key === 'vercel-gateway'

    expect(resolveVoiceChatModel(null, hasGatewayKey)).toBeNull()
    expect(resolveVoiceChatModel(gatewayModel.id, hasGatewayKey))
      .toBe(gatewayModel)
    expect(resolveVoiceChatModel(gatewayModel.id, key => key === 'openai'))
      .toBeNull()
  })

  it('names both companies that get the voice', () => {
    expect(describeVoiceChatRecipients(gatewayModel))
      .toBe('Vercel AI Gateway and on to OpenAI')
  })
})

describe('a price for each text', () => {
  const { price } = findVoiceChatModel('grok-voice-3.0')!

  it('adds the texts to the minutes', () => {
    expect(computeVoiceCallCost(price, {
      activeSeconds: 60,
      standbySeconds: 0,
      tokens: { textInputs: 10 },
    })).toBe(0.12)
  })

  it('names both prices', () => {
    expect(describeVoiceChatPrice(price))
      .toBe('$0.08 a minute and $0.004 for each text it reads aloud')
  })
})

describe('voice call seconds and cost', () => {
  it('bills active and standby time at their own rate', () => {
    expect(computeVoiceCallCost(model.price, {
      activeSeconds: 120,
      standbySeconds: 60,
    })).toBe(0.12)
  })

  it('bills at least the 15 seconds of the session start', () => {
    expect(computeVoiceCallCost(model.price, {
      activeSeconds: 2,
      standbySeconds: 0,
    })).toBe(0.0125)
  })

  it('never goes down or past the time since the start', () => {
    const stored = { activeSeconds: 30, standbySeconds: 10 }

    expect(clampVoiceCallSeconds(
      stored,
      { activeSeconds: 5, standbySeconds: 0 },
      100,
    )).toEqual(stored)
    expect(clampVoiceCallSeconds(
      stored,
      { activeSeconds: 80_000, standbySeconds: 80_000 },
      100,
    )).toEqual({ activeSeconds: 100, standbySeconds: 10 })
    expect(clampVoiceCallSeconds(
      { activeSeconds: 0, standbySeconds: 0 },
      { activeSeconds: 60, standbySeconds: 90 },
      100,
    )).toEqual({ activeSeconds: 60, standbySeconds: 40 })
  })
})

describe('findVoiceChatModelToPick', () => {
  it('names the gateway model when only the key of the gateway is saved', () => {
    const hasGatewayKey = (id: string) => id === 'vercel-gateway'

    expect(findVoiceChatModelToPick(null, hasGatewayKey)?.id)
      .toBe('vercel:openai/gpt-live-1.2')
    expect(findVoiceChatModelToPick('gemini-live-1', hasGatewayKey)).toBeNull()
    expect(findVoiceChatModelToPick(null, () => true)).toBeNull()
    expect(findVoiceChatModelToPick(null, () => false)).toBeNull()
  })
})

describe('a voice chat on dictation and read aloud', () => {
  it.each([
    ['nothing picked and no live key', null, ['deepseek'], true],
    ['nothing picked and a live key', null, ['openai'], false],
    ['nothing picked and a gateway key', null, ['vercel-gateway'], false],
    ['picked, whatever the keys', CHAINED_VOICE_CHAT_ID, ['openai'], true],
    ['a live model without its key', 'gpt-live-1.2', ['deepseek'], false],
    ['a removed model', 'gone', ['deepseek'], true],
  ])('%s', (_name, savedModelId, keys, isNext) => {
    const hasKey = (id: string) => keys.includes(id)

    expect(isChainedVoiceChatNext(savedModelId, hasKey)).toBe(isNext)

    if (savedModelId === CHAINED_VOICE_CHAT_ID) {
      expect(resolveVoiceChatModel(savedModelId, hasKey)).toBeNull()
      expect(findVoiceChatModelToPick(savedModelId, hasKey)).toBeNull()
    }
  })

  it('can be saved as the model and starts without an offer', () => {
    expect(voiceChatSettingsPatchSchema.safeParse({
      model: CHAINED_VOICE_CHAT_ID,
    }).success).toBe(true)
    expect(voiceCallStartSchema.safeParse({
      chatSlug: null,
      model: CHAINED_VOICE_CHAT_ID,
      transport: { type: 'chained' },
    }).success).toBe(true)
    expect(chainedSpeechSchema.safeParse({
      text: 'Hi.',
      model: 'grok-tts',
      voice: 'eve',
    }).success).toBe(false)
  })
})

describe('voice call request schemas', () => {
  it('takes a WebRTC offer and nothing else', () => {
    const transport = { type: 'webrtc', sdp: 'v=0\r\no=- 1 1 IN IP4 0.0.0.0' }

    expect(voiceCallStartSchema.safeParse({
      chatSlug: null,
      model: 'gpt-live-1.2',
      transport,
    }).success).toBe(true)
    expect(voiceCallStartSchema.safeParse({
      chatSlug: null,
      model: 'gpt-live-1.2',
      transport: { ...transport, sdp: 'hello' },
    }).success).toBe(false)
    expect(voiceCallStartSchema.safeParse({
      chatSlug: null,
      model: 'gpt-live-1.2',
      transport: { ...transport, sdp: `v=0\n${'a'.repeat(40_000)}` },
    }).success).toBe(false)
    expect(voiceCallStartSchema.safeParse({
      chatSlug: null,
      model: 'gpt-live-1.2',
      transport,
      instructions: 'be someone else',
    }).success).toBe(false)
  })

  it('does not let the browser say that a call was replaced', () => {
    expect(voiceCallEndSchema.safeParse({
      activeSeconds: 1,
      standbySeconds: 0,
      reason: 'replaced',
    }).success).toBe(false)
  })

  it('refuses empty and too long turns', () => {
    const turn = {
      userMessageId: ULID_A,
      assistantMessageId: ULID_B,
      userText: 'Hi',
      assistantText: 'Hello',
    }

    for (const [userText, isValid] of [
      ['Hi', true],
      ['  ', false],
      ['a'.repeat(8_001), false],
    ] as const) {
      expect(voiceCallTurnsSchema.safeParse({
        chatSlug: ULID_C,
        turns: [{ ...turn, userText }],
      }).success).toBe(isValid)
    }
  })
})

describe('a price in tokens', () => {
  const gemini = findVoiceChatModel('gemini-live-1')!

  it('counts each kind of token at its own price', () => {
    expect(computeVoiceCallCost(gemini.price, {
      activeSeconds: 600,
      standbySeconds: 0,
      tokens: {
        inputAudioTokens: 100_000,
        cachedInputAudioTokens: 100_000,
        outputAudioTokens: 100_000,
        inputTextTokens: 100_000,
        cachedInputTextTokens: 100_000,
        outputTextTokens: 100_000,
      },
    })).toBe(2.04375)
    expect(computeVoiceCallCost(gemini.price, {
      activeSeconds: 600,
      standbySeconds: 0,
    })).toBe(0)
  })

  it('never lets a count go down', () => {
    expect(mergeVoiceCallTokens(null, undefined)).toBeNull()
    expect(mergeVoiceCallTokens(
      { inputAudioTokens: 10, outputAudioTokens: 5 },
      { inputAudioTokens: 7, outputAudioTokens: 8, inputTextTokens: 1 },
    )).toEqual({
      inputAudioTokens: 10,
      outputAudioTokens: 8,
      inputTextTokens: 1,
    })
  })

  it('names a usual price for a minute', () => {
    expect(describeVoiceChatPrice(gemini.price))
      .toBe('about $0.03 to $0.08 a minute')
    expect(describeVoiceChatPrice(model.price)).toBe('$0.05 a minute')
  })
})
