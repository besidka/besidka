import { describe, expect, it } from 'vitest'
import {
  PRICE_CHECK_MAX_AGE_DAYS,
  codeSpan,
  compareGatewayCatalog,
  describePriceChange,
  escapeName,
  findDirectProviderGaps,
  findRepeatedSourceFailures,
  findStalePriceChecks,
  formatSourceFailures,
  formatVoiceDriftMarkdown,
  hasFindings,
  nextSourceFailureState,
  selectModelsWithoutLivePrice,
  normalizeCloudflarePrice,
  normalizeOpenRouterPrice,
  normalizeVercelPrice,
  readCloudflareModels,
  readModelsDevDirectModels,
  readOpenRouterModels,
  readVercelModels,
} from '../../../scripts/voice-models-drift.mjs'
import deepseek from '../../../providers/deepseek'
import google from '../../../providers/google'
import openai from '../../../providers/openai'
import qwen from '../../../providers/qwen'
import xai from '../../../providers/xai'
import reviewedList
  from '../../../providers/data/reviewed-uncurated-voice-models.json'
import {
  GATEWAY_TRANSCRIPTION_MODELS,
} from '#shared/utils/voice-input-gateway-models'

const minute = (perMinute: number) => {
  return { unit: 'minute', perMinute, display: '' }
}

function emptyReport() {
  return {
    gateways: {},
    directGaps: [],
    stalePriceChecks: [],
  }
}

describe('price normalization', () => {
  it('reads OpenRouter per-second, per-hour and per-token prices', () => {
    expect(normalizeOpenRouterPrice({ prompt: '0.000075', completion: '0' }))
      .toEqual({ unit: 'minute', perMinute: 0.0045 })
    expect(normalizeOpenRouterPrice({ prompt: '0.1', completion: '0' }))
      .toEqual({ unit: 'minute', perMinute: 0.00166667 })
    expect(normalizeOpenRouterPrice({
      prompt: '0.000002',
      completion: '0.000012',
    })).toEqual({
      unit: 'tokens',
      audioInputPerMillion: 2,
      textOutputPerMillion: 12,
    })
    expect(normalizeOpenRouterPrice({})).toBeNull()
  })

  it('reads Vercel per-second and per-audio-token prices', () => {
    expect(normalizeVercelPrice({
      input: '0',
      transcription_duration_cost_per_second: '0.000028',
    })).toEqual({ unit: 'minute', perMinute: 0.00168 })
    expect(normalizeVercelPrice({
      input: '0.00000125',
      output: '0.0000075',
      audio_input_token_cost: '0.00000125',
    })).toEqual({
      unit: 'tokens',
      audioInputPerMillion: 1.25,
      textOutputPerMillion: 7.5,
    })
    expect(normalizeVercelPrice({ input: '0.000001' })).toBeNull()
  })

  it('reads the Cloudflare per audio minute price, not the websocket one', () => {
    expect(normalizeCloudflarePrice([
      { property_id: 'partner', value: 'true' },
      {
        property_id: 'price',
        value: [
          { unit: 'per audio minute', price: 0.0052, currency: 'USD' },
          {
            unit: 'per audio minute (websocket)',
            price: 0.0092,
            currency: 'USD',
          },
        ],
      },
    ])).toEqual({ unit: 'minute', perMinute: 0.0052 })
    expect(normalizeCloudflarePrice([])).toBeNull()
  })
})

describe('catalog readers', () => {
  it('skips OpenRouter :free and :batch variants and keeps retire dates', () => {
    const models = readOpenRouterModels({
      data: [
        {
          id: 'a/model',
          name: 'A',
          created: 1797304159,
          expiration_date: '2026-12-22',
          pricing: { prompt: '0.0001', completion: '0' },
        },
        { id: 'a/model:free', pricing: { prompt: '0' } },
        { id: 'a/model:batch', pricing: { prompt: '0' } },
      ],
    })

    expect(models).toEqual([{
      id: 'a/model',
      name: 'A',
      releaseDate: '2026-12-15',
      retireDate: '2026-12-22',
      price: { unit: 'minute', perMinute: 0.006 },
    }])
  })

  it('keeps only priced Vercel transcription models', () => {
    const models = readVercelModels({
      data: [
        { id: 'x/chat', type: 'language', pricing: { input: '1' } },
        { id: 'x/realtime', type: 'transcription', pricing: {} },
        {
          id: 'x/stt',
          name: 'STT',
          type: 'transcription',
          released: 1773619200,
          pricing: { transcription_duration_cost_per_second: '0.0001' },
        },
        {
          id: 'x/old-stt',
          type: 'transcription',
          deprecated_at: 1798675200000,
          pricing: { transcription_duration_cost_per_second: '0.0001' },
        },
      ],
    })

    expect(models.map(model => model.id)).toEqual(['x/stt', 'x/old-stt'])
    expect(models[0]?.releaseDate).toBe('2026-03-16')
    expect(models[0]?.retireDate).toBeNull()
    expect(models[1]?.retireDate).toBe('2026-12-31')
  })

  it('reads Cloudflare model search results', () => {
    expect(readCloudflareModels({
      result: [{ name: '@cf/openai/whisper', properties: [] }],
    })).toEqual([{
      id: '@cf/openai/whisper',
      name: '@cf/openai/whisper',
      releaseDate: null,
      retireDate: null,
      price: null,
    }])
  })

  it('lists only speech-to-text models of the direct providers', () => {
    const models = readModelsDevDirectModels({
      alibaba: {
        models: {
          'qwen3-asr-flash': {
            name: 'Qwen3 ASR Flash',
            modalities: { input: ['audio'], output: ['text'] },
          },
          'qwen-omni': {
            name: 'Omni',
            modalities: { input: ['text', 'audio'], output: ['text'] },
          },
          'qwen-tts': {
            name: 'TTS',
            modalities: { input: ['text'], output: ['audio'] },
          },
        },
      },
      other: {
        models: {
          'whisper-x': {
            modalities: { input: ['audio'], output: ['text'] },
          },
        },
      },
    }, [{ id: 'qwen', modelsDevKey: 'alibaba' }])

    expect(models.map(model => model.id)).toEqual(['qwen/qwen3-asr-flash'])
  })
})

describe('describePriceChange', () => {
  it('ignores differences within one percent', () => {
    expect(describePriceChange(minute(0.0045), {
      unit: 'minute',
      perMinute: 0.00451,
    })).toBeNull()
  })

  it('reports a per-minute change', () => {
    expect(describePriceChange(minute(0.0045), {
      unit: 'minute',
      perMinute: 0.006,
    })).toBe('$0.0045 -> $0.006 / minute')
  })

  it('reports a unit change and token price changes', () => {
    expect(describePriceChange(minute(0.0045), {
      unit: 'tokens',
      audioInputPerMillion: 1,
      textOutputPerMillion: 2,
    })).toBe('unit changed from minute to tokens')
    expect(describePriceChange({
      unit: 'tokens',
      audioInputPerMillion: 1.25,
      textOutputPerMillion: 7.5,
      audioTokensPerSecond: 25,
      estimatedPerMinute: 0.0032,
      display: '',
    }, {
      unit: 'tokens',
      audioInputPerMillion: 1.25,
      textOutputPerMillion: 10,
    })).toBe('textOutputPerMillion $7.5 -> $10')
  })

  it('stays quiet when a source has no price', () => {
    expect(describePriceChange(minute(0.0045), null)).toBeNull()
  })
})

describe('compareGatewayCatalog', () => {
  const curated = [
    { id: 'a/kept', name: 'Kept', price: minute(0.001) },
    { id: 'a/repriced', name: 'Repriced', price: minute(0.001) },
    { id: 'a/gone', name: 'Gone', price: minute(0.001) },
    { id: 'partner/hidden', name: 'Hidden', price: minute(0.001) },
  ]
  const upstream = [
    {
      id: 'a/kept',
      name: 'Kept',
      releaseDate: null,
      retireDate: '2027-01-31',
      price: { unit: 'minute', perMinute: 0.001 },
    },
    {
      id: 'a/repriced',
      name: 'Repriced',
      releaseDate: null,
      retireDate: null,
      price: { unit: 'minute', perMinute: 0.002 },
    },
    {
      id: 'a/new',
      name: 'New',
      releaseDate: '2026-12-15',
      retireDate: null,
      price: null,
    },
    {
      id: 'a/rejected',
      name: 'Rejected',
      releaseDate: null,
      retireDate: null,
      price: null,
    },
  ]

  it('finds new, missing, repriced and retiring models', () => {
    const result = compareGatewayCatalog({
      curated,
      upstream,
      reviewed: { 'a/rejected': 'Stream only.', 'a/kept': 'Old reason.' },
      isChecked: (id: string) => !id.startsWith('partner/'),
      today: '2026-12-15',
    })

    expect(result.newModels.map(model => model.id)).toEqual(['a/new'])
    expect(result.missingModels).toEqual([{ id: 'a/gone', name: 'Gone' }])
    expect(result.priceChanges).toEqual([{
      id: 'a/repriced',
      change: '$0.001 -> $0.002 / minute',
    }])
    expect(result.retiring).toEqual([
      { id: 'a/kept', retireDate: '2027-01-31' },
    ])
    expect(result.staleReviewedIds).toEqual(['a/kept'])
  })

  it('stays quiet once a retire date is curated', () => {
    const result = compareGatewayCatalog({
      curated: [{ ...curated[0], retiredAt: '2027-01-31' }],
      upstream: [upstream[0]],
      reviewed: {},
    })

    expect(result.retiring).toEqual([])
  })

  it('never reports a model that already retired as new', () => {
    const result = compareGatewayCatalog({
      curated: [],
      upstream: [
        {
          id: '@cf/openai/whisper-tiny-en',
          name: 'whisper-tiny-en',
          releaseDate: null,
          retireDate: '2026-11-20',
          price: null,
        },
        {
          id: '@cf/new/retiring-later',
          name: 'retiring-later',
          releaseDate: null,
          retireDate: '2027-06-01',
          price: null,
        },
      ],
      reviewed: {},
      today: '2026-12-15',
    })

    expect(result.newModels.map(model => model.id))
      .toEqual(['@cf/new/retiring-later'])
  })
})

describe('findDirectProviderGaps', () => {
  it('maps gateway prefixes to direct providers and merges sources', () => {
    const gaps = findDirectProviderGaps({
      upstreamIds: [
        'openai/gpt-transcribe',
        'openai/new-stt',
        'openai/new-stt',
        'spacexai/grok-stt',
        'x-ai/grok-stt-3',
        'deepgram/nova-3',
      ],
      curatedDirectIds: new Set(['openai/gpt-transcribe']),
      reviewed: { 'xai/grok-stt': 'Gateway name of the direct model.' },
    })

    expect(gaps).toEqual([
      { id: 'openai/new-stt', sources: ['openai/new-stt'] },
      { id: 'xai/grok-stt-3', sources: ['x-ai/grok-stt-3'] },
    ])
  })
})

describe('findStalePriceChecks', () => {
  it(`flags prices checked more than ${PRICE_CHECK_MAX_AGE_DAYS} days ago`, () => {
    const stale = findStalePriceChecks([
      { id: 'fresh', priceCheckedAt: '2026-12-14' },
      { id: 'old', priceCheckedAt: '2026-08-01' },
      { id: 'never' },
    ], '2026-12-15')

    expect(stale.map(model => model.id)).toEqual(['never', 'old'])
  })

  it('never reports a gateway model whose price is compared live', () => {
    const old = { priceCheckedAt: '2026-01-01' }
    const models = selectModelsWithoutLivePrice({
      curatedDirect: [{ id: 'openai/gpt-transcribe', ...old }],
      gateways: {
        openrouter: [{ id: 'openai/gpt-transcribe', ...old }],
        vercel: [{ id: 'openai/gpt-transcribe', ...old }],
        cloudflare: [
          { id: '@cf/openai/whisper', ...old },
          { id: 'xai/grok-stt', ...old },
        ],
      },
    })
    const stale = findStalePriceChecks(models, '2027-03-20')

    expect(stale.map(model => model.id))
      .toEqual(['openai/gpt-transcribe', 'xai/grok-stt'])
  })

  it('checks the age of a model its source lists without a price', () => {
    const old = { priceCheckedAt: '2026-01-01' }
    const curated = [
      { id: '@cf/openai/whisper', price: minute(0.0005), ...old },
      { id: '@cf/deepgram/nova-3', price: minute(0.0052), ...old },
    ]
    const result = compareGatewayCatalog({
      curated,
      upstream: [
        { id: '@cf/openai/whisper', name: 'whisper', price: null },
        { id: '@cf/deepgram/nova-3', name: 'nova-3', price: minute(0.0052) },
      ],
      reviewed: {},
      today: '2027-03-20',
    })

    expect(result.unpricedIds).toEqual(['@cf/openai/whisper'])
    expect(hasFindings({ ...emptyReport(), gateways: { cloudflare: result } }))
      .toBe(false)

    const stale = findStalePriceChecks(selectModelsWithoutLivePrice({
      curatedDirect: [],
      gateways: { cloudflare: curated },
      unpricedIds: new Set(result.unpricedIds),
    }), '2027-03-20')

    expect(stale.map(model => model.id)).toEqual(['@cf/openai/whisper'])
  })

  it('leaves only the hand-priced models of the real catalog', () => {
    const models = selectModelsWithoutLivePrice({
      curatedDirect: [],
      gateways: GATEWAY_TRANSCRIPTION_MODELS,
    })

    expect(models.map(model => model.id).sort()).toEqual(
      GATEWAY_TRANSCRIPTION_MODELS.cloudflare
        .map(model => model.id)
        .filter(id => !id.startsWith('@cf/'))
        .sort(),
    )
  })
})

describe('source failures', () => {
  it('raises an alert only after two failed runs in a row', () => {
    const first = nextSourceFailureState(
      null,
      [{ sourceId: 'cloudflare', reason: 'HTTP 429 Too Many Requests' }],
      '2026-12-15',
    )

    expect(first.sources.cloudflare?.runs).toBe(1)
    expect(findRepeatedSourceFailures(first)).toEqual([])

    const second = nextSourceFailureState(
      first,
      [{ sourceId: 'cloudflare', reason: 'HTTP 429 Too Many Requests' }],
      '2026-12-18',
    )

    expect(findRepeatedSourceFailures(second)).toEqual([{
      sourceId: 'cloudflare',
      runs: 2,
      since: '2026-12-15',
      reason: 'HTTP 429 Too Many Requests',
    }])
  })

  it('forgets a source once it answers again', () => {
    const failing = nextSourceFailureState(
      { sources: { vercel: { runs: 3, since: '2026-12-08' } } },
      [],
      '2026-12-18',
    )

    expect(failing).toEqual({ sources: {} })
  })

  it('renders a stable list without the run count', () => {
    const body = formatSourceFailures([
      { sourceId: 'vercel', runs: 2, since: '2026-12-15', reason: 'HTTP 503' },
    ])
    const later = formatSourceFailures([
      { sourceId: 'vercel', runs: 3, since: '2026-12-15', reason: 'HTTP 503' },
    ])

    expect(body).toBe('- Vercel AI Gateway: HTTP 503 (failing since 2026-12-15)')
    expect(later).toBe(body)
  })
})

describe('Markdown escaping', () => {
  it('escapes names that could become links, images or mentions', () => {
    expect(escapeName('![x](https://evil.test) @team #1'))
      .toBe('\\!\\[x\\]\\(https://evil.test\\) &#64;team \\#1')
  })

  it('keeps a backtick inside the code span', () => {
    expect(codeSpan('a/b')).toBe('`a/b`')
    expect(codeSpan('a`b')).toBe('`` a`b ``')
  })
})

describe('formatVoiceDriftMarkdown', () => {
  it('is empty when nothing needs a human', () => {
    const report = emptyReport()

    expect(hasFindings(report)).toBe(false)
    expect(formatVoiceDriftMarkdown(report)).toBe('')
  })

  it('renders every section that has items', () => {
    const report = {
      ...emptyReport(),
      gateways: {
        openrouter: {
          newModels: [{
            id: 'a/new',
            name: 'New @ model',
            releaseDate: '2026-12-15',
            retireDate: '2027-01-01',
          }],
          missingModels: [],
          priceChanges: [{ id: 'a/old', change: '$1 -> $2 / minute' }],
          retiring: [],
          staleReviewedIds: [],
        },
      },
      directGaps: [{ id: 'qwen/asr', sources: ['qwen/asr'] }],
    }
    const markdown = formatVoiceDriftMarkdown(report)

    expect(hasFindings(report)).toBe(true)
    expect(markdown).toContain('### OpenRouter')
    expect(markdown).toContain(
      '- `a/new` (New &#64; model, released 2026-12-15, retires 2027-01-01)',
    )
    expect(markdown).toContain('- `a/old`: $1 -> $2 / minute')
    expect(markdown).toContain('- `qwen/asr` (seen as `qwen/asr`)')
    expect(markdown).not.toContain('Curated models the source no longer')
  })
})

describe('providers/data/reviewed-uncurated-voice-models.json', () => {
  const curatedDirectIds = new Set(
    [openai, google, xai, deepseek, qwen].flatMap((provider) => {
      return (provider.transcriptionModels ?? []).map((model) => {
        return `${provider.id}/${model.id}`
      })
    }),
  )
  const lists: Record<string, Record<string, string>> = {
    openrouter: reviewedList.openrouter,
    vercel: reviewedList.vercel,
    cloudflare: reviewedList.cloudflare,
    direct: reviewedList.direct,
  }

  it('gives a reason for every reviewed id', () => {
    for (const list of Object.values(lists)) {
      for (const reason of Object.values(list)) {
        expect(reason.trim().length).toBeGreaterThan(0)
      }
    }
  })

  it('never lists an id that is curated', () => {
    for (const gatewayId of ['openrouter', 'vercel', 'cloudflare'] as const) {
      const curatedIds = GATEWAY_TRANSCRIPTION_MODELS[gatewayId]
        .map(model => model.id)

      for (const id of Object.keys(lists[gatewayId] ?? {})) {
        expect(curatedIds, `${gatewayId} ${id}`).not.toContain(id)
      }
    }

    for (const id of Object.keys(lists.direct ?? {})) {
      expect(curatedDirectIds.has(id), id).toBe(false)
    }
  })
})
