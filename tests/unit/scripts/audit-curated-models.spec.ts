import { describe, expect, it } from 'vitest'
import {
  findClosestCuratedId,
  findDeprecatedCuratedModels,
  findUncuratedModels,
  formatDeprecatedCuratedModelsWarning,
  formatUncuratedModelsReport,
  formatUnreviewedModelsMarkdown,
} from '../../../scripts/audit-curated-models.mjs'

describe('findUncuratedModels', () => {
  it('excludes curated ids and keeps the rest', () => {
    const remoteModels = {
      'gpt-5.6': { name: 'GPT-5.6', release_date: '2026-07-09' },
      'gpt-5.6-sol': { name: 'GPT-5.6 Sol', release_date: '2026-07-09' },
      'gpt-4o': { name: 'GPT-4o', release_date: '2024-05-13' },
    }
    const curatedIds = new Set(['gpt-5.6'])

    const uncurated = findUncuratedModels(remoteModels, curatedIds)

    expect(uncurated.map(model => model.id)).toEqual([
      'gpt-5.6-sol',
      'gpt-4o',
    ])
  })

  it('sorts newest release date first', () => {
    const remoteModels = {
      old: { name: 'Old', release_date: '2023-01-01' },
      new: { name: 'New', release_date: '2026-01-01' },
      mid: { name: 'Mid', release_date: '2025-01-01' },
    }

    const uncurated = findUncuratedModels(remoteModels, new Set())

    expect(uncurated.map(model => model.id)).toEqual(['new', 'mid', 'old'])
  })

  it('sorts entries without a release date last', () => {
    const remoteModels = {
      dated: { name: 'Dated', release_date: '2025-01-01' },
      undated: { name: 'Undated' },
    }

    const uncurated = findUncuratedModels(remoteModels, new Set())

    expect(uncurated.map(model => model.id)).toEqual(['dated', 'undated'])
  })

  it('returns an empty list when everything is curated', () => {
    const remoteModels = {
      'gpt-5.6': { name: 'GPT-5.6', release_date: '2026-07-09' },
    }
    const curatedIds = new Set(['gpt-5.6'])

    const uncurated = findUncuratedModels(remoteModels, curatedIds)

    expect(uncurated).toEqual([])
  })
})

describe('formatUncuratedModelsReport', () => {
  it('groups the report by provider with counts and release dates', () => {
    const report = formatUncuratedModelsReport([
      {
        providerId: 'openai',
        models: [
          { id: 'gpt-5.6-sol', name: 'GPT-5.6 Sol', releaseDate: '2026-07-09' },
        ],
      },
      {
        providerId: 'google',
        models: [],
      },
    ])

    expect(report).toContain('openai (1 not curated):')
    expect(report).toContain(
      '    - gpt-5.6-sol (GPT-5.6 Sol, released 2026-07-09)',
    )
    expect(report).toContain('google (0 not curated):')
  })
})

describe('findDeprecatedCuratedModels', () => {
  it('flags a curated id whose upstream status is deprecated', () => {
    const remoteModels = {
      'gemini-3.1-flash-lite-preview': {
        name: 'Gemini 3.1 Flash Lite Preview',
        status: 'deprecated',
      },
      'gemini-3.1-pro-preview': {
        name: 'Gemini 3.1 Pro Preview',
      },
    }
    const curatedIds = new Set([
      'gemini-3.1-flash-lite-preview',
      'gemini-3.1-pro-preview',
    ])

    const deprecated = findDeprecatedCuratedModels(remoteModels, curatedIds)

    expect(deprecated).toEqual([
      {
        id: 'gemini-3.1-flash-lite-preview',
        name: 'Gemini 3.1 Flash Lite Preview',
      },
    ])
  })

  it('ignores a deprecated model that is not curated', () => {
    const remoteModels = {
      'gpt-4': { name: 'GPT-4', status: 'deprecated' },
    }

    const deprecated = findDeprecatedCuratedModels(remoteModels, new Set())

    expect(deprecated).toEqual([])
  })

  it('ignores non-deprecated statuses', () => {
    const remoteModels = {
      'veo-3.1-generate-preview': { name: 'Veo 3.1', status: 'beta' },
    }
    const curatedIds = new Set(['veo-3.1-generate-preview'])

    const deprecated = findDeprecatedCuratedModels(remoteModels, curatedIds)

    expect(deprecated).toEqual([])
  })
})

describe('formatDeprecatedCuratedModelsWarning', () => {
  it('returns null when nothing is deprecated', () => {
    const warning = formatDeprecatedCuratedModelsWarning([
      { providerId: 'openai', models: [] },
      { providerId: 'google', models: [] },
    ])

    expect(warning).toBeNull()
  })

  it('formats a distinct warning grouped by provider/id', () => {
    const warning = formatDeprecatedCuratedModelsWarning([
      {
        providerId: 'google',
        models: [{
          id: 'gemini-3.1-flash-lite-preview',
          name: 'Gemini 3.1 Flash Lite Preview',
        }],
      },
    ])

    expect(warning).toContain('⚠ DEPRECATED')
    expect(warning).toContain(
      '  - google/gemini-3.1-flash-lite-preview '
      + '(Gemini 3.1 Flash Lite Preview)',
    )
  })
})

describe('findUncuratedModels cost', () => {
  it('returns the cost when input and output are both numbers', () => {
    const [model] = findUncuratedModels({
      'gemini-4-argon': {
        name: 'Gemini 4 Argon',
        release_date: '2026-12-01',
        cost: { input: 4, output: 20, cache_read: 0.4 },
      },
    }, new Set())

    expect(model.cost).toEqual({ input: 4, output: 20 })
  })

  it('omits the cost when one side is missing', () => {
    const models = findUncuratedModels({
      free: { name: 'Free', cost: { input: 0 } },
      unpriced: { name: 'Unpriced' },
    }, new Set())

    expect(models.every(model => !('cost' in model))).toBe(true)
  })
})

describe('findClosestCuratedId', () => {
  const curatedIds = [
    'claude-haiku-5-5',
    'claude-opus-5-5',
    'claude-sonnet-5-5',
    'gemini-3.8-flash',
    'gemini-4-argon',
    'gpt-6-luna',
    'gpt-6-sol',
    'gpt-6.1-sol',
    'gpt-6.1-terra',
    'o3',
    'o3-mini',
    'qwen3-max',
    'qwen3.7-max',
    'qwen3.8-flash',
    'qwen3.8-max',
    'qwen3.8-omni-flash',
  ]

  it('points a new sibling at the curated id of its family', () => {
    expect(findClosestCuratedId('gemini-4-hydrogen', curatedIds))
      .toBe('gemini-4-argon')
  })

  it('treats a brand with a new first token as a new family', () => {
    expect(findClosestCuratedId('qwen4-max', curatedIds)).toBeNull()
    expect(findClosestCuratedId('qwen4-35b-a3b', curatedIds)).toBeNull()
  })

  it('treats a brand alone as no family', () => {
    expect(findClosestCuratedId('claude-fable-5-2', curatedIds)).toBeNull()
    expect(findClosestCuratedId('gemini-transcribe-1', ['gemini-4-argon']))
      .toBeNull()
  })

  it('matches a new minor version of a family with a versioned brand', () => {
    expect(findClosestCuratedId('qwen3.9-max', curatedIds))
      .toBe('qwen3.8-max')
    expect(findClosestCuratedId('o3-pro', curatedIds)).toBe('o3-mini')
  })

  it('prefers a candidate that shares the last token', () => {
    expect(findClosestCuratedId('qwen3.9-flash', [
      'qwen3.8-flash',
      'qwen3.8-max',
    ])).toBe('qwen3.8-flash')
    expect(findClosestCuratedId('gemini-3.9-flash', curatedIds))
      .toBe('gemini-3.8-flash')
  })

  it('prefers the longest shared token prefix after the last token', () => {
    expect(findClosestCuratedId('claude-opus-5-6', [
      'claude-opus-5-6-preview',
      'claude-opus-5-5',
      'claude-opus-4',
    ])).toBe('claude-opus-5-6-preview')
  })

  it('accepts the shared family prefix when nothing is closer', () => {
    expect(findClosestCuratedId('gpt-6.3-astra', curatedIds))
      .toBe('gpt-6.1-terra')
  })

  it('breaks a full tie with the lexicographically greatest id', () => {
    expect(findClosestCuratedId('gemini-3-argon', [
      'gemini-3-pro',
      'gemini-3-flash',
    ])).toBe('gemini-3-pro')
  })

  it('does not match on a partial token', () => {
    expect(findClosestCuratedId('gpt-60-x', ['gpt-6-sol'])).toBeNull()
  })

  it('returns null without curated ids', () => {
    expect(findClosestCuratedId('gpt-6', [])).toBeNull()
  })
})

describe('formatUnreviewedModelsMarkdown details', () => {
  it('shows the price and the closest curated id', () => {
    const markdown = formatUnreviewedModelsMarkdown([{
      providerId: 'google',
      models: [{
        id: 'gemini-4-argon',
        name: 'Gemini 4 Argon',
        releaseDate: '2026-12-01',
        cost: { input: 4, output: 20 },
        closestCuratedId: 'gemini-4-flash',
      }],
    }])

    expect(markdown).toContain(
      '- `gemini-4-argon` (Gemini 4 Argon, released 2026-12-01, '
      + '$4 / $20 per 1M, closest curated: `gemini-4-flash`)',
    )
  })

  it('says new family for a null closest curated id only', () => {
    const [familyLine, unknownLine] = formatUnreviewedModelsMarkdown([{
      providerId: 'alibaba',
      models: [
        { id: 'qwen4-max', name: 'Qwen4 Max', closestCuratedId: null },
        { id: 'qwen3.9-max', name: 'Qwen3.9 Max' },
      ],
    }]).split('\n').filter(line => line.startsWith('- '))

    expect(familyLine).toBe(
      '- `qwen4-max` (Qwen4 Max, released unknown, new family)',
    )
    expect(unknownLine).toBe(
      '- `qwen3.9-max` (Qwen3.9 Max, released unknown)',
    )
  })

  it('trims trailing zeros from fractional prices', () => {
    const markdown = formatUnreviewedModelsMarkdown([{
      providerId: 'openai',
      models: [{
        id: 'gpt-x',
        name: 'GPT X',
        releaseDate: '2026-12-01',
        cost: { input: 1.5, output: 7.5 },
      }],
    }])

    expect(markdown).toContain('$1.5 / $7.5 per 1M')
    expect(markdown).not.toContain('closest curated')
  })

  it('keeps escaping an @ in the name', () => {
    const markdown = formatUnreviewedModelsMarkdown([{
      providerId: 'openai',
      models: [{
        id: 'gpt-x',
        name: 'GPT @user',
        cost: { input: 1, output: 2 },
      }],
    }])

    expect(markdown).toContain('GPT &#64;user')
    expect(markdown).not.toContain('@user')
  })
})
