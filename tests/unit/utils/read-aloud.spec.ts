import { describe, expect, it } from 'vitest'
import {
  computeReadAloudCost,
  describeReadAloudRecipients,
  DEVICE_VOICE_ID,
  findDefaultModelOfVoice,
  findReadAloudModel,
  getReadAloudPieces,
  getReadAloudPrice,
  getReadAloudVendorId,
  isReadAloudGateway,
  listReadAloudVoices,
  mergeReadAloudSettings,
  READ_ALOUD_ROUTE_IDS,
  readAloudSettingsPatchSchema,
  resolveReadAloudModel,
  resolveReadAloudSettings,
  resolveReadAloudVoice,
} from '#shared/utils/read-aloud'
import { READ_ALOUD_MODELS } from '#shared/utils/read-aloud-models'
import {
  addReadAloudUsage,
  sumReadAloudCost,
  sumReadAloudSeconds,
} from '#shared/utils/read-aloud-usage'
import {
  getPersistedEmptyAnswerFailureText,
} from '#shared/utils/chat-failure-text'

function text(value: string) {
  return [{ type: 'text', text: value }]
}

function withKeys(...providers: string[]) {
  return (provider: string) => providers.includes(provider)
}

describe('the read aloud catalog', () => {
  it('covers every route and has unique ids', () => {
    expect(new Set(READ_ALOUD_MODELS.map(model => model.route)))
      .toEqual(new Set(READ_ALOUD_ROUTE_IDS))
    expect(new Set(READ_ALOUD_MODELS.map(model => model.id)).size)
      .toBe(READ_ALOUD_MODELS.length)
  })

  it('uses no OpenAI model that shuts down on 2027-01-06', () => {
    const ids = READ_ALOUD_MODELS.map(model => model.apiId).join(' ')

    expect(ids).not.toMatch(/(^| )(openai\/)?(tts-1|gpt-4o-mini-tts)/)
  })

  it.each(READ_ALOUD_MODELS)('$id has its default voices', (model) => {
    for (const voiceId of model.defaultVoiceIds) {
      expect(model.voices.map(voice => voice.id)).toContain(voiceId)
    }

    for (const presentation of ['feminine', 'masculine'] as const) {
      const [voice] = listReadAloudVoices(model, presentation)

      expect(voice).toBeDefined()
    }
  })
})

describe('resolveReadAloudModel', () => {
  it('takes the first direct provider with a key', () => {
    expect(resolveReadAloudModel(null, withKeys('openai', 'xai'))?.route)
      .toBe('openai')
  })

  it('uses the default of the site only when nothing is saved', () => {
    const resolve = (saved: string | null, ...keys: string[]) => {
      return resolveReadAloudModel(saved, withKeys(...keys), 'grok-tts')?.id
    }

    expect(resolve(null, 'google', 'xai')).toBe('grok-tts')
    expect(resolve(null, 'google')).not.toBe('grok-tts')
    expect(resolve(DEVICE_VOICE_ID, 'xai')).toBeUndefined()
  })

  it('knows the provider of a call by its voice', () => {
    const defaults = READ_ALOUD_MODELS.filter(({ route }) => {
      return ['google', 'openai', 'xai'].includes(route)
    })

    for (const { route, voices } of defaults) {
      for (const voice of voices) {
        expect(findDefaultModelOfVoice(voice.id)?.route).toBe(route)
      }
    }

    expect(findDefaultModelOfVoice('nobody')).toBeNull()
  })

  it('never picks a gateway on its own', () => {
    expect(resolveReadAloudModel(null, withKeys(
      'openrouter',
      'vercel-gateway',
      'cloudflare-gateway',
    ))).toBeNull()
  })

  it('uses a gateway model that the user picked', () => {
    const model = READ_ALOUD_MODELS.find(({ route }) => route === 'vercel')!

    expect(resolveReadAloudModel(model.id, withKeys('vercel-gateway', 'google')))
      .toBe(model)
  })

  it('does not move a saved model without a key to another provider', () => {
    expect(resolveReadAloudModel('grok-tts', withKeys('google'))).toBeNull()
  })

  it('keeps the voice of the device when it is picked', () => {
    expect(resolveReadAloudModel(DEVICE_VOICE_ID, withKeys('google')))
      .toBeNull()
  })

  it.each(['deepseek', 'qwen'])(
    'does not start %s without a choice',
    (provider) => {
      expect(resolveReadAloudModel(null, withKeys(provider))).toBeNull()
    },
  )
})

describe('read aloud voices', () => {
  const google = findReadAloudModel('gemini-3.8-flash-lite-tts')!
  const openai = findReadAloudModel('gpt-realtime-2.1-mini')!

  it('keeps a voice for each presentation', () => {
    const masculine = listReadAloudVoices(google, 'masculine')[1]!
    const settings = mergeReadAloudSettings(resolveReadAloudSettings(null), {
      voices: { gemini: { masculine: masculine.id } },
    })

    expect(resolveReadAloudVoice(google, settings).presentation)
      .toBe('feminine')
    expect(resolveReadAloudVoice(google, {
      ...settings,
      presentation: 'masculine',
    })).toEqual(masculine)
  })

  it('reads the voice of a model without female and male voices', () => {
    const settings = resolveReadAloudSettings({
      voices: { openai: { any: 'ash' } },
    })

    expect(resolveReadAloudVoice(openai, settings).id).toBe('ash')
  })

  it('falls back when the saved voice is gone', () => {
    const settings = resolveReadAloudSettings({
      voices: { openai: { any: 'gone' } },
    })

    expect(openai.defaultVoiceIds)
      .toContain(resolveReadAloudVoice(openai, settings).id)
  })
})

describe('read aloud settings', () => {
  it('adds accepted notices and keeps the older ones', () => {
    const first = mergeReadAloudSettings(resolveReadAloudSettings(null), {
      noticeAckRecipients: ['google'],
    })

    expect(mergeReadAloudSettings(first, { noticeAckRecipients: ['xai'] }))
      .toMatchObject({ noticeAckRecipients: ['google', 'xai'] })
  })

  it.each([
    { presentation: 'other' },
    { voices: { unknown: { any: 'x' } } },
    { noticeAckRecipients: ['anthropic'] },
    { noticeAckRecipients: ['openrouter'] },
    { extra: true },
  ])('refuses %j', (patch) => {
    expect(readAloudSettingsPatchSchema.safeParse(patch).success).toBe(false)
  })
})

describe('who gets the text', () => {
  it('names the gateway and the provider behind it', () => {
    const model = READ_ALOUD_MODELS.find(({ route, voiceSet }) => {
      return route === 'openrouter' && voiceSet === 'gemini'
    })!

    expect(isReadAloudGateway(model.route)).toBe(true)
    expect(describeReadAloudRecipients(model)).toMatch(/^OpenRouter and on to /)
    expect(getReadAloudVendorId(model)).toBe('google')
  })
})

describe('getReadAloudPieces', () => {
  it('leaves out tables with and without lines at their sides', () => {
    const pieces = getReadAloudPieces(text([
      'Use a | b in a pipe.',
      '',
      'Name | Price',
      '--- | :---:',
      'First | 10',
      'Second | 20',
      '',
      '| Third | 30 |',
      'After the table.',
    ].join('\n')))

    expect(pieces).toEqual(['Use a | b in a pipe. After the table.'])
  })

  it('reads the prose and leaves out code, tables and other parts', () => {
    const pieces = getReadAloudPieces([
      { type: 'reasoning', text: 'Hidden thought.' },
      ...text('Hello there.\n\n```js\nconst secret = 1\n```\n\nBye now.'),
      { type: 'tool-search', output: 'result' },
    ])
    const joined = pieces.join(' ')

    expect(joined).toContain('Hello there.')
    expect(joined).toContain('Bye now.')
    expect(joined).not.toMatch(/secret|Hidden|result/)
  })

  it('leaves out an error card', () => {
    expect(getReadAloudPieces(text(getPersistedEmptyAnswerFailureText())))
      .toEqual([])
  })

  it('starts short and never goes over the limit of a provider', () => {
    const pieces = getReadAloudPieces(text(
      Array.from({ length: 80 }, (_item, index) => {
        return `Sentence number ${index} says a few plain words.`
      }).join(' '),
    ))

    expect(pieces.length).toBeGreaterThan(3)
    expect(pieces[0]!.length).toBeLessThanOrEqual(160)

    for (const piece of pieces) {
      expect(piece.length).toBeLessThanOrEqual(600)
    }

    expect(pieces.join(' ')).toContain('Sentence number 79')
  })

  it('takes away brackets that a voice reads as an instruction', () => {
    expect(getReadAloudPieces(text('Now [whisper] <b>this</b> loudly.')).join())
      .not.toMatch(/[[\]<>]/)
  })

  it.each([[null], [[]], [text('```\ncode\n```')], [text('***')]])(
    'finds nothing to read in %j',
    (parts) => {
      expect(getReadAloudPieces(parts)).toEqual([])
    },
  )

  it('gives the same pieces for the same parts', () => {
    const parts = text('One. Two. Three.')

    expect(getReadAloudPieces(parts)).toEqual(getReadAloudPieces(parts))
  })
})

describe('the cost', () => {
  it('counts characters, and a Chinese one as the provider bills it', () => {
    const price = {
      unit: 'character' as const,
      perMillion: 10,
      charactersPerHan: 2,
    }

    expect(computeReadAloudCost({ price }, 'abcd', 1)).toBe(0.00004)
    expect(computeReadAloudCost({ price }, '\u4F60\u597D', 1)).toBe(0.00004)
  })

  it('counts text tokens and seconds of sound', () => {
    const price = {
      unit: 'token' as const,
      inputText: 1,
      outputAudio: 10,
      audioTokensPerSecond: 25,
    }

    expect(computeReadAloudCost({ price }, 'a'.repeat(400), 10))
      .toBe(0.0026)
  })

  it('takes a later price from its day', () => {
    const model = {
      price: { unit: 'character' as const, perMillion: 1 },
      laterPrices: [{
        from: '2027-02-01',
        price: { unit: 'character' as const, perMillion: 2 },
      }],
    }

    expect(getReadAloudPrice(model, new Date('2027-01-31T23:00:00Z')))
      .toBe(model.price)
    expect(getReadAloudPrice(model, new Date('2027-02-01T00:00:00Z')))
      .toBe(model.laterPrices[0]!.price)
  })

  it('adds up the pieces for each model', () => {
    const usage = {
      model: 'grok-tts',
      route: 'xai' as const,
      characters: 10,
      seconds: 2,
      requests: 1,
      cost: 0.5,
    }
    const record = addReadAloudUsage(
      addReadAloudUsage(addReadAloudUsage(null, usage), usage),
      { ...usage, model: 'deepseek-tts', route: 'deepseek' },
    )

    expect(record['grok-tts']).toMatchObject({ requests: 2, cost: 1 })
    expect(sumReadAloudCost(record)).toBe(1.5)
    expect(sumReadAloudSeconds(record)).toBe(6)
    expect(sumReadAloudCost(null)).toBe(0)
  })
})
