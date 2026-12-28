import { describe, expect, it } from 'vitest'
import type { Providers } from '#shared/types/providers.d'
import type {
  MessageVoiceInput,
  TranscriptionModel,
} from '#shared/types/voice-input.d'
import {
  coversVoiceInputLanguage,
  DEFAULT_VOICE_INPUT_SETTINGS,
  VOICE_INPUT_MAX_MODELS_PER_MESSAGE,
  VOICE_INPUT_MAX_REQUESTS_PER_MESSAGE,
  VOICE_INPUT_MAX_SECONDS_PER_MESSAGE,
  addVoiceInputUsage,
  computeVoiceInputCost,
  findTranscriptionModel,
  formatVoiceInputDuration,
  VOICE_INPUT_LANGUAGE_TIER_MIN,
  countVoiceInputLanguages,
  findTranscriptionModelByRoute,
  getVoiceInputLanguageTier,
  getVoiceInputRouteKeyProviderId,
  getVoiceInputTransferProviderId,
  isVoiceInputDirectProviderId,
  isVoiceInputGatewayRoute,
  isVoiceInputRouteId,
  listTranscriptionModels,
  messageVoiceInputListSchema,
  messageVoiceInputSchema,
  normalizeMessageVoiceInput,
  resolveVoiceInputModel,
  resolveVoiceInputSettings,
  sumMessageVoiceInputCost,
  sumMessageVoiceInputSeconds,
  voiceInputMetaSchema,
  voiceInputSettingsPatchSchema,
  voiceInputSettingsSchema,
} from '#shared/utils/voice-input'

function createModel(
  overrides: Partial<TranscriptionModel> = {},
): TranscriptionModel {
  return {
    id: 'voice-a',
    name: 'Voice A',
    description: 'Test model',
    price: { unit: 'minute', perMinute: 0.006, display: '$0.006 / minute' },
    priceTier: '$$',
    languages: { coverage: 'broad', autoDetect: true, hint: 'multiple' },
    returnsLanguage: true,
    priceSource: 'https://example.com',
    priceCheckedAt: '2026-12-14',
    ...overrides,
  }
}

function createProviders(
  openaiModels: TranscriptionModel[],
  googleModels: TranscriptionModel[],
): Providers {
  return [
    {
      id: 'anthropic',
      name: 'Anthropic',
      models: [],
      transcriptionModels: [createModel({ id: 'should-be-ignored' })],
    },
    {
      id: 'openai',
      name: 'OpenAI',
      models: [],
      transcriptionModels: openaiModels,
    },
    {
      id: 'google',
      name: 'Google',
      models: [],
      transcriptionModels: googleModels,
    },
  ] as unknown as Providers
}

const openaiDefault = createModel({ id: 'openai-default', default: true })
const openaiOther = createModel({ id: 'openai-other' })
const googleDefault = createModel({ id: 'google-default', default: true })

const providers = createProviders(
  [openaiOther, openaiDefault],
  [googleDefault],
)

describe('listTranscriptionModels', () => {
  it('lists direct voice providers first with their provider name', () => {
    const entries = listTranscriptionModels(providers)
    const direct = entries.filter(entry => entry.gateway === null)

    expect(direct.map((entry) => {
      return `${entry.provider}:${entry.model.id}`
    })).toEqual([
      'openai:openai-other',
      'openai:openai-default',
      'google:google-default',
    ])
    expect(entries.slice(0, 3)).toEqual(direct)
    expect(entries[0]!.providerName).toBe('OpenAI')
    expect(entries[0]!.id).toBe('openai-other')
  })

  it('lists gateway models after the direct ones with prefixed ids', () => {
    const gatewayEntries = listTranscriptionModels(providers)
      .filter(entry => entry.gateway !== null)

    expect(gatewayEntries.length).toBeGreaterThan(0)

    for (const entry of gatewayEntries) {
      expect(entry.route).toBe(entry.gateway)
      expect(entry.id).toBe(`${entry.gateway}:${entry.model.id}`)
    }

    const openRouterWhisper = gatewayEntries.find((entry) => {
      return entry.id === 'openrouter:openai/whisper-large-v3-turbo'
    })

    expect(openRouterWhisper?.provider).toBe('openai')
    expect(openRouterWhisper?.providerName).toBe('OpenRouter')
  })

  it('lists only gateway models when no provider has voice models', () => {
    expect(listTranscriptionModels([] as unknown as Providers)
      .every(entry => entry.gateway !== null)).toBe(true)
  })
})

describe('voice input route ids', () => {
  it('accepts the five voice providers as direct providers only', () => {
    expect(isVoiceInputDirectProviderId('openai')).toBe(true)
    expect(isVoiceInputDirectProviderId('google')).toBe(true)
    expect(isVoiceInputDirectProviderId('xai')).toBe(true)
    expect(isVoiceInputDirectProviderId('deepseek')).toBe(true)
    expect(isVoiceInputDirectProviderId('qwen')).toBe(true)
    expect(isVoiceInputDirectProviderId('openrouter')).toBe(false)
    expect(isVoiceInputDirectProviderId('anthropic')).toBe(false)
    expect(isVoiceInputDirectProviderId('moonshotai')).toBe(false)
  })

  it('names the voice transfer consent a route needs', () => {
    const entries = listTranscriptionModels(providers)
    const byId = (id: string) => {
      return entries.find(entry => entry.id === id)!
    }

    expect(getVoiceInputTransferProviderId({
      route: 'deepseek',
      gateway: null,
      model: openaiDefault,
    })).toBe('deepseek')
    expect(getVoiceInputTransferProviderId(byId('openai-default'))).toBeNull()
    expect(getVoiceInputTransferProviderId(
      byId('openrouter:qwen/qwen3-asr-1.7b'),
    )).toBe('qwen')
    expect(getVoiceInputTransferProviderId(
      byId('cloudflare:@cf/openai/whisper-large-v3-turbo'),
    )).toBeNull()
  })

  it('accepts the three gateways as routes', () => {
    expect(isVoiceInputRouteId('vercel')).toBe(true)
    expect(isVoiceInputRouteId('cloudflare')).toBe(true)
    expect(isVoiceInputRouteId('openrouter')).toBe(true)
    expect(isVoiceInputRouteId('anthropic')).toBe(false)
    expect(isVoiceInputGatewayRoute('vercel')).toBe(true)
    expect(isVoiceInputGatewayRoute('openai')).toBe(false)
  })

  it('maps each route to the provider of its saved key', () => {
    expect(getVoiceInputRouteKeyProviderId('openai')).toBe('openai')
    expect(getVoiceInputRouteKeyProviderId('xai')).toBe('xai')
    expect(getVoiceInputRouteKeyProviderId('vercel')).toBe('vercel-gateway')
    expect(getVoiceInputRouteKeyProviderId('cloudflare'))
      .toBe('cloudflare-gateway')
    expect(getVoiceInputRouteKeyProviderId('openrouter')).toBe('openrouter')
  })
})

describe('getVoiceInputLanguageTier', () => {
  it('shows no icon for one language', () => {
    expect(getVoiceInputLanguageTier({
      coverage: 'listed',
      codes: ['en'],
      autoDetect: false,
      hint: 'none',
    })).toBe('single')
  })

  it('is few from two languages and many from fifteen', () => {
    const listed = (count: number) => {
      return getVoiceInputLanguageTier({
        coverage: 'broad',
        count,
        autoDetect: true,
        hint: 'single',
      })
    }

    expect(VOICE_INPUT_LANGUAGE_TIER_MIN).toEqual({ few: 2, many: 15 })
    expect(listed(2)).toBe('few')
    expect(listed(4)).toBe('few')
    expect(listed(14)).toBe('few')
    expect(listed(15)).toBe('many')
    expect(listed(99)).toBe('many')
  })

  it('treats broad coverage without a count as many', () => {
    expect(getVoiceInputLanguageTier({
      coverage: 'broad',
      autoDetect: true,
      hint: 'single',
    })).toBe('many')
  })

  it('keeps unpublished coverage apart', () => {
    const languages = {
      coverage: 'unknown' as const,
      autoDetect: true,
      hint: 'none' as const,
    }

    expect(getVoiceInputLanguageTier(languages)).toBe('unknown')
    expect(countVoiceInputLanguages(languages)).toBeNull()
  })
})

describe('findTranscriptionModel', () => {
  it('finds a model by route and model id', () => {
    expect(findTranscriptionModelByRoute(providers, 'google', 'google-default')
      ?.id).toBe('google-default')
    expect(findTranscriptionModelByRoute(providers, 'openai', 'google-default'))
      .toBeUndefined()
    expect(findTranscriptionModel(
      providers,
      'cloudflare:@cf/openai/whisper-large-v3-turbo',
    )?.route).toBe('cloudflare')
  })

  it('finds a model by id and ignores unknown ids', () => {
    expect(findTranscriptionModel(providers, 'google-default')?.provider)
      .toBe('google')
    expect(findTranscriptionModel(providers, 'nope')).toBeUndefined()
    expect(findTranscriptionModel(providers, 'should-be-ignored'))
      .toBeUndefined()
  })
})

describe('resolveVoiceInputModel', () => {
  const hasAll = () => true

  it('uses the saved model when its provider has a key', () => {
    const entry = resolveVoiceInputModel(providers, 'google-default', hasAll)

    expect(entry?.model.id).toBe('google-default')
  })

  it('never swaps a saved model without a key for another provider', () => {
    const entry = resolveVoiceInputModel(
      providers,
      'google-default',
      providerId => providerId === 'openai',
    )

    expect(entry).toBeNull()
  })

  it('uses the default of the site only when nothing is saved', () => {
    const resolve = (saved: string | null, keyed: string[]) => {
      return resolveVoiceInputModel(
        providers,
        saved,
        route => keyed.includes(route),
        'google-default',
      )?.id ?? null
    }

    expect(resolve(null, ['openai', 'google'])).toBe('google-default')
    expect(resolve(null, ['openai', 'xai'])).toBeNull()
    expect(resolve(null, ['openai'])).not.toBe('google-default')
    expect(resolve('unknown', ['google'])).toBeNull()
  })

  it('never takes a gateway as the default of the site', () => {
    const gatewayEntry = listTranscriptionModels(providers)
      .find(entry => entry.gateway)!

    expect(resolveVoiceInputModel(
      providers,
      null,
      route => route === gatewayEntry.route,
      gatewayEntry.id,
    )).toBeNull()
  })

  it('returns null for an unknown saved model', () => {
    expect(resolveVoiceInputModel(providers, 'unknown', hasAll)).toBeNull()
  })

  it('uses the only keyed direct provider when nothing is saved', () => {
    expect(resolveVoiceInputModel(
      providers,
      undefined,
      providerId => providerId === 'google',
    )?.model.id).toBe('google-default')
  })

  it('asks for a choice with several direct keys and nothing saved', () => {
    expect(resolveVoiceInputModel(providers, null, hasAll)).toBeNull()
    expect(resolveVoiceInputModel(
      providers,
      null,
      providerId => providerId === 'openai' || providerId === 'google',
    )).toBeNull()
  })

  it('uses the only direct key next to a gateway key', () => {
    expect(resolveVoiceInputModel(
      providers,
      null,
      route => route === 'google' || route === 'openrouter',
    )?.model.id).toBe('google-default')
  })

  it('never picks a gateway when nothing is saved', () => {
    expect(resolveVoiceInputModel(
      providers,
      null,
      route => route === 'openrouter',
    )).toBeNull()
  })

  it('takes the first model of a provider without a default', () => {
    const noDefault = createProviders([openaiOther], [])
    const entry = resolveVoiceInputModel(
      noDefault,
      null,
      providerId => providerId === 'openai',
    )

    expect(entry?.model.id).toBe('openai-other')
  })

  it('returns null without any key', () => {
    expect(resolveVoiceInputModel(providers, null, () => false)).toBeNull()
    expect(resolveVoiceInputModel(
      providers,
      'openai-default',
      () => false,
    )).toBeNull()
  })

  it('returns null for a deprecated saved model', () => {
    const deprecated = createProviders(
      [
        createModel({ id: 'old', status: 'deprecated' }),
        openaiDefault,
      ],
      [],
    )

    expect(resolveVoiceInputModel(deprecated, 'old', hasAll)).toBeNull()
  })

  it('finds a language outside a published list', () => {
    const listed = {
      coverage: 'listed' as const,
      codes: ['en', 'pt-br'],
      autoDetect: true,
      hint: 'single' as const,
    }

    expect(coversVoiceInputLanguage(listed, 'uk')).toBe(false)
    expect(coversVoiceInputLanguage(listed, 'en-US')).toBe(true)
    expect(coversVoiceInputLanguage(listed, 'pt')).toBe(true)
    expect(coversVoiceInputLanguage(
      { coverage: 'broad', autoDetect: true, hint: 'single' },
      'uk',
    )).toBe(true)
  })

  it('moves a retired saved model to its replacement on the same route', () => {
    const replaced = createProviders(
      [
        createModel({
          id: 'old',
          retiredAt: '2020-01-01',
          replacedBy: 'openai-other',
        }),
        openaiDefault,
        openaiOther,
      ],
      [googleDefault],
    )

    expect(resolveVoiceInputModel(replaced, 'old', hasAll)?.model.id)
      .toBe('openai-other')
    expect(resolveVoiceInputModel(
      replaced,
      'old',
      providerId => providerId === 'google',
    )).toBeNull()
  })

  it('keeps a saved model until its retirement day', () => {
    const scheduled = createProviders(
      [
        createModel({
          id: 'old',
          retiredAt: '2999-01-01',
          replacedBy: 'openai-other',
        }),
        openaiOther,
      ],
      [],
    )

    expect(resolveVoiceInputModel(scheduled, 'old', hasAll)?.model.id)
      .toBe('old')
  })

  it('ignores a replacement that is legacy or on another route', () => {
    const replacements = createProviders(
      [
        createModel({
          id: 'old',
          status: 'deprecated',
          replacedBy: 'older',
        }),
        createModel({ id: 'older', status: 'deprecated' }),
        createModel({
          id: 'elsewhere',
          status: 'deprecated',
          replacedBy: 'google-default',
        }),
      ],
      [googleDefault],
    )

    expect(resolveVoiceInputModel(replacements, 'old', hasAll)).toBeNull()
    expect(resolveVoiceInputModel(replacements, 'elsewhere', hasAll))
      .toBeNull()
  })

  it('never picks a deprecated default for the only key', () => {
    const deprecatedDefault = createProviders(
      [
        createModel({ id: 'old', default: true, status: 'deprecated' }),
        openaiOther,
      ],
      [googleDefault],
    )

    expect(resolveVoiceInputModel(
      deprecatedDefault,
      null,
      providerId => providerId === 'openai',
    )?.model.id).toBe('openai-other')
  })

  it('returns null when every model is deprecated', () => {
    const allDeprecated = createProviders(
      [createModel({ id: 'old', status: 'deprecated' })],
      [],
    )

    expect(resolveVoiceInputModel(allDeprecated, null, hasAll)).toBeNull()
  })
})

describe('computeVoiceInputCost', () => {
  it('charges per minute of audio for minute prices', () => {
    const model = createModel({
      price: { unit: 'minute', perMinute: 0.006, display: '' },
    })

    expect(computeVoiceInputCost(model, 30, 999)).toBeCloseTo(0.003, 10)
    expect(computeVoiceInputCost(model, 0, 10)).toBe(0)
  })

  it('charges audio input and text output tokens for token prices', () => {
    const model = createModel({
      price: {
        unit: 'tokens',
        audioInputPerMillion: 1.25,
        textOutputPerMillion: 7.5,
        audioTokensPerSecond: 25,
        estimatedPerMinute: 0.0032,
        display: '',
      },
    })
    const expected = (60 * 25 * 1.25 + (400 / 4) * 7.5) / 1_000_000

    expect(computeVoiceInputCost(model, 60, 400)).toBeCloseTo(expected, 12)
  })
})

describe('voiceInputSettingsSchema', () => {
  const valid = {
    model: null,
    language: 'pl',
    holdSpace: true,
    noticeAckProviders: ['google'],
    silenceNoticeSeen: false,
  }

  it('accepts a full valid settings object', () => {
    expect(voiceInputSettingsSchema.safeParse(valid).success).toBe(true)
    expect(voiceInputSettingsSchema.safeParse({
      ...valid,
      language: 'pt-BR',
    }).success).toBe(true)
  })

  it('rejects unknown keys', () => {
    expect(voiceInputSettingsSchema.safeParse({
      ...valid,
      extra: 1,
    }).success).toBe(false)
  })
})

describe('voiceInputSettingsPatchSchema', () => {
  it('accepts partial patches including an empty one', () => {
    expect(voiceInputSettingsPatchSchema.safeParse({}).success).toBe(true)
    expect(voiceInputSettingsPatchSchema.safeParse({
      model: 'gpt-transcribe',
    }).success).toBe(true)
    expect(voiceInputSettingsPatchSchema.safeParse({
      holdSpace: null,
    }).success).toBe(true)
  })

  it('rejects unknown keys', () => {
    expect(voiceInputSettingsPatchSchema.safeParse({
      apiKey: 'secret',
    }).success).toBe(false)
  })

  it('rejects oversized and malformed values', () => {
    expect(voiceInputSettingsPatchSchema.safeParse({
      model: 'm'.repeat(101),
    }).success).toBe(false)
    expect(voiceInputSettingsPatchSchema.safeParse({
      model: '',
    }).success).toBe(false)
    expect(voiceInputSettingsPatchSchema.safeParse({
      language: 'English',
    }).success).toBe(false)
    expect(voiceInputSettingsPatchSchema.safeParse({
      language: 'en_US',
    }).success).toBe(false)
    expect(voiceInputSettingsPatchSchema.safeParse({
      noticeAckProviders: Array.from({ length: 11 }, () => 'openai'),
    }).success).toBe(false)
    expect(voiceInputSettingsPatchSchema.safeParse({
      noticeAckProviders: ['x'.repeat(41)],
    }).success).toBe(false)
  })
})

describe('voiceInputMetaSchema', () => {
  const valid = { dictationId: 'abcd1234-efgh', sequence: 0 }

  it('accepts the minimal and the full form', () => {
    expect(voiceInputMetaSchema.safeParse(valid).success).toBe(true)
    expect(voiceInputMetaSchema.safeParse({
      ...valid,
      sequence: 999,
      language: null,
      context: 'hello',
    }).success).toBe(true)
    expect(voiceInputMetaSchema.safeParse({
      ...valid,
      language: 'en-US',
    }).success).toBe(true)
  })

  it('rejects unknown keys', () => {
    expect(voiceInputMetaSchema.safeParse({
      ...valid,
      userId: 1,
    }).success).toBe(false)
  })

  it('rejects a bad dictation id or sequence', () => {
    expect(voiceInputMetaSchema.safeParse({
      ...valid,
      dictationId: 'short',
    }).success).toBe(false)
    expect(voiceInputMetaSchema.safeParse({
      ...valid,
      dictationId: 'a'.repeat(65),
    }).success).toBe(false)
    expect(voiceInputMetaSchema.safeParse({
      ...valid,
      dictationId: 'has space here',
    }).success).toBe(false)
    expect(voiceInputMetaSchema.safeParse({
      ...valid,
      sequence: 1000,
    }).success).toBe(false)
    expect(voiceInputMetaSchema.safeParse({
      ...valid,
      sequence: -1,
    }).success).toBe(false)
    expect(voiceInputMetaSchema.safeParse({
      ...valid,
      sequence: 1.5,
    }).success).toBe(false)
  })

  it('caps the context at 300 characters', () => {
    expect(voiceInputMetaSchema.safeParse({
      ...valid,
      context: 'x'.repeat(300),
    }).success).toBe(true)
    expect(voiceInputMetaSchema.safeParse({
      ...valid,
      context: 'x'.repeat(301),
    }).success).toBe(false)
  })
})

describe('messageVoiceInputSchema', () => {
  const valid = {
    model: 'gpt-transcribe',
    provider: 'openai',
    seconds: 12.5,
    requests: 2,
    characters: 80,
    cost: 0.001,
  }

  it('accepts a valid entry with or without cost', () => {
    expect(messageVoiceInputSchema.safeParse(valid).success).toBe(true)

    const { cost: _cost, ...withoutCost } = valid

    expect(messageVoiceInputSchema.safeParse(withoutCost).success).toBe(true)
  })

  it('rejects unknown keys and out of range numbers', () => {
    expect(messageVoiceInputSchema.safeParse({
      ...valid,
      text: 'leak',
    }).success).toBe(false)
    expect(messageVoiceInputSchema.safeParse({
      ...valid,
      seconds: VOICE_INPUT_MAX_SECONDS_PER_MESSAGE + 1,
    }).success).toBe(false)
    expect(messageVoiceInputSchema.safeParse({
      ...valid,
      requests: 0,
    }).success).toBe(false)
    expect(messageVoiceInputSchema.safeParse({
      ...valid,
      requests: VOICE_INPUT_MAX_REQUESTS_PER_MESSAGE + 1,
    }).success).toBe(false)
    expect(messageVoiceInputSchema.safeParse({
      ...valid,
      characters: -1,
    }).success).toBe(false)
    expect(messageVoiceInputSchema.safeParse({
      ...valid,
      cost: 101,
    }).success).toBe(false)
  })
})

describe('messageVoiceInputListSchema', () => {
  const entry = {
    model: 'gpt-transcribe',
    provider: 'openai',
    seconds: 1,
    requests: 1,
    characters: 1,
  }

  it('accepts up to the per message model cap', () => {
    const list = Array.from(
      { length: VOICE_INPUT_MAX_MODELS_PER_MESSAGE },
      () => entry,
    )

    expect(messageVoiceInputListSchema.safeParse(list).success).toBe(true)
    expect(messageVoiceInputListSchema.safeParse([]).success).toBe(true)
  })

  it('rejects a list over the cap', () => {
    const list = Array.from(
      { length: VOICE_INPUT_MAX_MODELS_PER_MESSAGE + 1 },
      () => entry,
    )

    expect(messageVoiceInputListSchema.safeParse(list).success).toBe(false)
  })
})

describe('resolveVoiceInputSettings', () => {
  it('returns the defaults for null and undefined', () => {
    expect(resolveVoiceInputSettings(null))
      .toEqual(DEFAULT_VOICE_INPUT_SETTINGS)
    expect(resolveVoiceInputSettings(undefined))
      .toEqual(DEFAULT_VOICE_INPUT_SETTINGS)
  })

  it('merges a partial value over the defaults', () => {
    expect(resolveVoiceInputSettings({ language: 'uk' })).toEqual({
      model: null,
      language: 'uk',
      holdSpace: null,
      noticeAckProviders: [],
      silenceNoticeSeen: false,
    })
  })

  it('keeps saved acknowledgements and never shares the default array', () => {
    expect(resolveVoiceInputSettings({
      noticeAckProviders: ['google'],
    }).noticeAckProviders).toEqual(['google'])

    const first = resolveVoiceInputSettings(null)

    first.noticeAckProviders.push('openai')

    expect(DEFAULT_VOICE_INPUT_SETTINGS.noticeAckProviders).toEqual([])
  })
})

describe('addVoiceInputUsage', () => {
  const usage = {
    model: 'gpt-transcribe',
    provider: 'openai',
    seconds: 5,
    characters: 40,
    cost: 0.01,
  }

  it('adds a new model entry with one request by default', () => {
    expect(addVoiceInputUsage([], usage)).toEqual([
      {
        model: 'gpt-transcribe',
        provider: 'openai',
        seconds: 5,
        requests: 1,
        characters: 40,
        cost: 0.01,
      },
    ])
  })

  it('uses the optional requests argument', () => {
    expect(addVoiceInputUsage([], usage, 3)[0]!.requests).toBe(3)
  })

  it('merges usage of the same model without mutating the input', () => {
    const totals: MessageVoiceInput[] = addVoiceInputUsage([], usage)
    const merged = addVoiceInputUsage(totals, {
      ...usage,
      seconds: 2.5,
      characters: 10,
      cost: 0.005,
    }, 2)

    expect(merged).toHaveLength(1)
    expect(merged[0]).toMatchObject({
      seconds: 7.5,
      requests: 3,
      characters: 50,
    })
    expect(merged[0]!.cost).toBeCloseTo(0.015, 10)
    expect(totals[0]!.requests).toBe(1)
  })

  it('treats a missing cost as zero when merging', () => {
    const totals = addVoiceInputUsage([], { ...usage, cost: undefined })
    const merged = addVoiceInputUsage(totals, { ...usage, cost: undefined })

    expect(merged[0]!.cost).toBe(0)
  })

  it('keeps separate entries per model', () => {
    const totals = addVoiceInputUsage(
      addVoiceInputUsage([], usage),
      { ...usage, model: 'gemini-transcribe-1', provider: 'google' },
    )

    expect(totals.map(entry => entry.model)).toEqual([
      'gpt-transcribe',
      'gemini-transcribe-1',
    ])
  })

  it('caps the number of models per message', () => {
    let totals: MessageVoiceInput[] = []

    for (let index = 0; index < 6; index++) {
      totals = addVoiceInputUsage(totals, { ...usage, model: `m-${index}` })
    }

    expect(totals).toHaveLength(VOICE_INPUT_MAX_MODELS_PER_MESSAGE)
    expect(totals.map(entry => entry.model)).toEqual([
      'm-0',
      'm-1',
      'm-2',
      'm-3',
    ])
  })
})

describe('normalizeMessageVoiceInput', () => {
  const entry: MessageVoiceInput = {
    model: 'openai-default',
    provider: 'openai',
    seconds: 60,
    requests: 2,
    characters: 100,
    cost: 999,
  }

  it('returns null for empty input', () => {
    expect(normalizeMessageVoiceInput(providers, null)).toBeNull()
    expect(normalizeMessageVoiceInput(providers, undefined)).toBeNull()
    expect(normalizeMessageVoiceInput(providers, [])).toBeNull()
  })

  it('recomputes a forged cost from the catalog', () => {
    const [result] = normalizeMessageVoiceInput(providers, [entry])!

    expect(result!.provider).toBe('openai')
    expect(result!.cost).toBeCloseTo(0.006, 10)
  })

  it('drops an entry whose route does not offer the model', () => {
    expect(normalizeMessageVoiceInput(providers, [
      { ...entry, provider: 'google' },
    ])).toBeNull()
  })

  it('keeps a gateway entry and prices it from the gateway catalog', () => {
    const [result] = normalizeMessageVoiceInput(providers, [{
      ...entry,
      model: '@cf/openai/whisper-large-v3-turbo',
      provider: 'cloudflare',
    }])!

    expect(result!.provider).toBe('cloudflare')
    expect(result!.cost).toBeCloseTo(0.000513, 10)
  })

  it('drops unknown models and returns null when none remain', () => {
    expect(normalizeMessageVoiceInput(providers, [
      { ...entry, model: 'made-up' },
    ])).toBeNull()
    expect(normalizeMessageVoiceInput(providers, [
      { ...entry, model: 'made-up' },
      { ...entry, model: 'google-default', provider: 'google' },
    ])!.map(item => item.model)).toEqual(['google-default'])
  })

  it('clamps seconds, requests and characters', () => {
    const [result] = normalizeMessageVoiceInput(providers, [{
      ...entry,
      seconds: 999_999,
      requests: 99_999,
      characters: -5,
    }])!

    expect(result!.seconds).toBe(VOICE_INPUT_MAX_SECONDS_PER_MESSAGE)
    expect(result!.requests).toBe(VOICE_INPUT_MAX_REQUESTS_PER_MESSAGE)
    expect(result!.characters).toBe(0)

    const [low] = normalizeMessageVoiceInput(providers, [{
      ...entry,
      seconds: -3,
      requests: 0,
    }])!

    expect(low!.seconds).toBe(0)
    expect(low!.requests).toBe(1)
  })

  it('rounds seconds to two decimals', () => {
    const [result] = normalizeMessageVoiceInput(providers, [{
      ...entry,
      seconds: 1.23456,
    }])!

    expect(result!.seconds).toBe(1.23)
  })

  it('looks only at the first entries up to the model cap', () => {
    const many = Array.from({ length: 6 }, () => entry)

    expect(normalizeMessageVoiceInput(providers, many))
      .toHaveLength(VOICE_INPUT_MAX_MODELS_PER_MESSAGE)
  })
})

describe('sumMessageVoiceInputCost and sumMessageVoiceInputSeconds', () => {
  const entries: MessageVoiceInput[] = [
    {
      model: 'a',
      provider: 'openai',
      seconds: 10,
      requests: 1,
      characters: 1,
      cost: 0.5,
    },
    {
      model: 'b',
      provider: 'google',
      seconds: 5.5,
      requests: 1,
      characters: 1,
    },
  ]

  it('sums cost treating a missing cost as zero', () => {
    expect(sumMessageVoiceInputCost(entries)).toBe(0.5)
  })

  it('sums seconds', () => {
    expect(sumMessageVoiceInputSeconds(entries)).toBe(15.5)
  })

  it('returns zero for null, undefined and empty lists', () => {
    expect(sumMessageVoiceInputCost(null)).toBe(0)
    expect(sumMessageVoiceInputCost(undefined)).toBe(0)
    expect(sumMessageVoiceInputSeconds([])).toBe(0)
    expect(sumMessageVoiceInputSeconds(null)).toBe(0)
  })
})

describe('formatVoiceInputDuration', () => {
  it('formats seconds under a minute', () => {
    expect(formatVoiceInputDuration(0)).toBe('0 s')
    expect(formatVoiceInputDuration(7.4)).toBe('7 s')
    expect(formatVoiceInputDuration(59.4)).toBe('59 s')
  })

  it('formats whole and partial minutes', () => {
    expect(formatVoiceInputDuration(60)).toBe('1 min')
    expect(formatVoiceInputDuration(125)).toBe('2 min 5 s')
    expect(formatVoiceInputDuration(3600)).toBe('60 min')
  })

  it('clamps negative values to zero', () => {
    expect(formatVoiceInputDuration(-10)).toBe('0 s')
  })
})
