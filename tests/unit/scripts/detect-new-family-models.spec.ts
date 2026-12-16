import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import anthropic from '../../../providers/anthropic'
import google from '../../../providers/google'
import openai from '../../../providers/openai'
import xai from '../../../providers/xai'
import deepseek from '../../../providers/deepseek'
import moonshotai from '../../../providers/moonshotai'
import {
  insertAuditedCannotDisableEntry,
  isSafeModelId,
  renderCuratedEntry,
} from '../../../scripts/detect-model-successors.mjs'
import {
  MAX_DRAFTS_PER_RUN,
  findNewFamilyDrafts,
  formatNewFamilyDraftsReport,
  insertCuratedEntryFirst,
  isDraftTemplate,
  isSkippedDraftId,
  pickDraftTemplate,
  toReportText,
} from '../../../scripts/detect-new-family-models.mjs'

const repositoryRoot = resolve(__dirname, '../../..')
const now = new Date('2026-12-16T00:00:00Z')

function buildUpstreamModel(overrides = {}) {
  return {
    name: 'Model Name',
    description: 'Model description',
    release_date: '2026-12-01',
    cost: { input: 1, output: 5 },
    tool_call: true,
    reasoning: true,
    modalities: { input: ['text', 'image'], output: ['text'] },
    limit: { context: 400_000, output: 128_000 },
    ...overrides,
  }
}

function buildCuratedModel(id: string, overrides = {}) {
  return {
    id,
    price: { tokens: 1_000_000 },
    tools: ['web_search'],
    reasoning: { mode: 'levels', levels: ['low', 'medium', 'high'] },
    ...overrides,
  }
}

const provider = {
  id: 'openai',
  models: [
    buildCuratedModel('gpt-6.3-astra', {
      reasoning: {
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
        cannotDisable: true,
        defaultLevel: 'medium',
      },
    }),
    buildCuratedModel('gpt-6.1-terra'),
    buildCuratedModel('gpt-6-luna', { tools: [] }),
    buildCuratedModel('gpt-4.1', { reasoning: undefined }),
  ],
}

const curatedUpstream = {
  'gpt-6.3-astra': buildUpstreamModel({ cost: { input: 8, output: 40 } }),
  'gpt-6.1-terra': buildUpstreamModel({ cost: { input: 1, output: 5 } }),
  'gpt-6-luna': buildUpstreamModel({ cost: { input: 0.1, output: 0.5 } }),
  'gpt-4.1': buildUpstreamModel({
    reasoning: false,
    cost: { input: 2, output: 8 },
  }),
}

function buildCatalog(models: Record<string, unknown>) {
  return { openai: { models: { ...curatedUpstream, ...models } } }
}

function findDrafts(
  models: Record<string, unknown>,
  options: Record<string, unknown> = {},
) {
  return findNewFamilyDrafts({
    providers: [provider],
    catalog: buildCatalog(models),
    reviewedList: { providers: {} },
    now,
    ...options,
  })
}

describe('isSkippedDraftId', () => {
  it.each([
    'gemini-flash-latest',
    'gemini-4-carbon-preview',
    'gemini-4-exp',
    'gemini-4-exp-1206',
    'claude-opus-4-5-20251101',
    'gpt-6-2026-11-24',
    'deepseek-v4.1-flash-1214',
  ])('skips %s', (id) => {
    expect(isSkippedDraftId(id)).toBe(true)
  })

  it.each(['gpt-6.3-astra-healthcare', 'kimi-k3.1-pro-highspeed', 'o5'])(
    'keeps %s',
    (id) => {
      expect(isSkippedDraftId(id)).toBe(false)
    },
  )
})

describe('isDraftTemplate', () => {
  it('accepts a plain chat model', () => {
    expect(isDraftTemplate(buildCuratedModel('gpt-6.1-terra'))).toBe(true)
  })

  it.each([
    ['research', { research: { kind: 'openai' } }],
    ['image generation', { imageGeneration: { sizes: [] } }],
    ['lifecycle status', { status: 'deprecated' }],
    ['retirement date', { retiredAt: '2027-01-01' }],
    ['always-on reasoning', {
      reasoning: undefined,
      reasoningAlwaysOn: true,
    }],
    ['a non-token price', { price: { tokens: 1, display: '$0.04' } }],
  ])('rejects a model with %s', (_label, overrides) => {
    expect(isDraftTemplate(buildCuratedModel('model-1', overrides)))
      .toBe(false)
  })
})

describe('pickDraftTemplate', () => {
  const remoteModels = buildCatalog({}).openai.models

  it('copies the curated model a variant is named after', () => {
    const template = pickDraftTemplate(
      provider,
      'gpt-6.3-astra-healthcare',
      buildUpstreamModel({ cost: { input: 0.5, output: 2 } }),
      remoteModels,
    )

    expect(template?.id).toBe('gpt-6.3-astra')
  })

  it('copies the closest price for a new family', () => {
    const template = pickDraftTemplate(
      provider,
      'gpt-7-nova',
      buildUpstreamModel({ cost: { input: 0.9, output: 6 } }),
      remoteModels,
    )

    expect(template?.id).toBe('gpt-6.1-terra')
  })

  it('only copies a template with the same reasoning support', () => {
    const template = pickDraftTemplate(
      provider,
      'gpt-7-nova',
      buildUpstreamModel({
        reasoning: false,
        cost: { input: 8, output: 40 },
      }),
      remoteModels,
    )

    expect(template?.id).toBe('gpt-4.1')
  })

  it('returns null when no template matches', () => {
    const template = pickDraftTemplate(
      { id: 'openai', models: [buildCuratedModel('gpt-6.1-terra')] },
      'gpt-7-nova',
      buildUpstreamModel({ reasoning: false }),
      remoteModels,
    )

    expect(template).toBeNull()
  })
})

describe('findNewFamilyDrafts', () => {
  it('drafts a new family with its template', () => {
    const { drafts, skipped } = findDrafts({
      'gpt-7-nova': buildUpstreamModel({ name: 'GPT-7 Nova' }),
    })

    expect(skipped).toEqual([])
    expect(drafts).toHaveLength(1)
    expect(drafts[0]).toMatchObject({
      providerId: 'openai',
      modelId: 'gpt-7-nova',
      name: 'GPT-7 Nova',
      releaseDate: '2026-12-01',
      templateId: 'gpt-6.1-terra',
    })
  })

  it('drafts a premium variant of a curated model', () => {
    const { drafts } = findDrafts({
      'gpt-6.3-astra-pro': buildUpstreamModel({
        cost: { input: 30, output: 180 },
      }),
    })

    expect(drafts.map(draft => draft.templateId)).toEqual(['gpt-6.3-astra'])
  })

  it.each([
    ['is curated', 'gpt-6.1-terra', {}],
    ['is a preview', 'gpt-7-nova-preview', {}],
    ['cannot call tools', 'gpt-7-nova', { tool_call: false }],
    ['has a lifecycle status', 'gpt-7-nova', { status: 'beta' }],
    ['does not output text', 'gpt-7-nova', {
      modalities: { input: ['text'], output: ['audio'] },
    }],
    ['lacks a description', 'gpt-7-nova', { description: undefined }],
    ['is free upstream', 'gpt-7-nova', { cost: { input: 0, output: 0 } }],
    ['is older than 120 days', 'gpt-7-nova', { release_date: '2026-08-01' }],
    ['has no release date', 'gpt-7-nova', { release_date: undefined }],
    ['is older than its curated family', 'gpt-6.0-terra', {}],
    ['has a price given as a string', 'gpt-7-nova', {
      cost: { input: '1', output: '5' },
    }],
    ['has a release date that is not a date', 'gpt-7-nova', {
      release_date: '2026-12-01`\ninjected',
    }],
  ])('skips an id that %s', (_label, id, overrides) => {
    const { drafts, skipped } = findDrafts({
      [id]: buildUpstreamModel(overrides),
    })

    expect(drafts).toEqual([])
    expect(skipped).toEqual([])
  })

  it.each([
    ['a quote', 'gpt-7-nova\', x: process.exit(1), y: \''],
    ['a newline', 'gpt-7-nova\ndraft_count=0'],
    ['a backtick', 'gpt-7-nova`id`'],
    ['a dollar sign', 'gpt-7-nova${process.env.HOME}'],
    ['a space', 'gpt-7 nova'],
    ['an upper-case letter', 'GPT-7-nova'],
    ['a slash', 'openai/gpt-7-nova'],
    ['a leading dash', '-gpt-7-nova'],
  ])('never drafts or reports an id with %s', (_label, id) => {
    const { drafts, skipped } = findDrafts({
      [id]: buildUpstreamModel(),
    })

    expect(drafts).toEqual([])
    expect(skipped).toEqual([])
  })

  it('keeps a hostile upstream name out of the report fence', () => {
    const { drafts } = findDrafts({
      'gpt-7-nova': buildUpstreamModel({
        name: 'Nova```\n## injected\r\u0000',
      }),
    })

    expect(drafts[0].name).toBe('Nova ## injected')
    const report = formatNewFamilyDraftsReport({ drafts, skipped: [] })

    for (const character of ['`', '\r', String.fromCharCode(0)]) {
      expect(report).not.toContain(character)
    }
  })

  it('skips reviewed, excluded and declined ids', () => {
    const { drafts } = findNewFamilyDrafts({
      providers: [provider],
      catalog: buildCatalog({
        'gpt-7-nova': buildUpstreamModel(),
        'gpt-7-mira': buildUpstreamModel(),
        'gpt-6-astra': buildUpstreamModel(),
      }),
      reviewedList: {
        providers: { openai: { 'gpt-7-nova': 'Not a chat model' } },
      },
      excludedIds: new Set(['gpt-7-mira']),
      now,
    })

    expect(drafts).toEqual([])
  })

  it('drafts only the newest version of a family', () => {
    const { drafts } = findDrafts({
      'gpt-6-astra-healthcare': buildUpstreamModel(),
      'gpt-6.2-astra-healthcare': buildUpstreamModel(),
      'gpt-6.3-astra-healthcare': buildUpstreamModel(),
    })

    expect(drafts.map(draft => draft.modelId))
      .toEqual(['gpt-6.3-astra-healthcare'])
  })

  it('lists a candidate with no template as skipped', () => {
    const { drafts, skipped } = findNewFamilyDrafts({
      providers: [{
        id: 'openai',
        models: [buildCuratedModel('gpt-6.1-terra')],
      }],
      catalog: {
        openai: {
          models: {
            'gpt-6.1-terra': curatedUpstream['gpt-6.1-terra'],
            'gpt-7-nova': buildUpstreamModel({ reasoning: false }),
          },
        },
      },
      reviewedList: { providers: {} },
      now,
    })

    expect(drafts).toEqual([])
    expect(skipped).toEqual([{
      providerId: 'openai',
      id: 'gpt-7-nova',
      reason: 'no curated model with matching reasoning to copy from',
    }])
  })

  it('drafts the newest releases first up to the limit', () => {
    const { drafts, skipped } = findDrafts({
      'gpt-7-alpha': buildUpstreamModel({ release_date: '2026-12-01' }),
      'gpt-7-beta': buildUpstreamModel({ release_date: '2026-12-10' }),
      'gpt-7-gamma': buildUpstreamModel({ release_date: '2026-11-01' }),
      'gpt-7-delta': buildUpstreamModel({ release_date: '2026-12-10' }),
    })

    expect(MAX_DRAFTS_PER_RUN).toBe(3)
    expect(drafts.map(draft => draft.modelId)).toEqual([
      'gpt-7-beta',
      'gpt-7-delta',
      'gpt-7-alpha',
    ])
    expect(skipped).toEqual([{
      providerId: 'openai',
      id: 'gpt-7-gamma',
      reason: 'over the limit of 3 drafts a run',
    }])
  })

  it('reads a provider through its models.dev key', () => {
    const { drafts } = findNewFamilyDrafts({
      providers: [{ ...provider, id: 'qwen', modelsDevKey: 'openai' }],
      catalog: buildCatalog({ 'gpt-7-nova': buildUpstreamModel() }),
      reviewedList: { providers: {} },
      now,
    })

    expect(drafts.map(draft => draft.providerId)).toEqual(['qwen'])
  })
})

describe('isSafeModelId', () => {
  it('accepts every curated id', () => {
    const ids = [anthropic, google, openai, xai, deepseek, moonshotai]
      .flatMap(curatedProvider => curatedProvider.models.map(model => model.id))

    expect(ids.filter(id => !isSafeModelId(id))).toEqual([])
  })

  it('makes renderCuratedEntry refuse an unsafe id', () => {
    expect(() => {
      return renderCuratedEntry({
        id: 'gpt-7\', x: 1, y: \'',
        template: buildCuratedModel('gpt-6.1-terra'),
      })
    }).toThrow(/unsafe model id/)
  })
})

describe('toReportText', () => {
  it('removes backticks and control characters and bounds the length', () => {
    expect(toReportText('a`b\nc\td')).toBe('a b c d')
    expect(toReportText('x'.repeat(200))).toHaveLength(80)
    expect(toReportText(undefined)).toBe('')
  })
})

describe('insertCuratedEntryFirst', () => {
  const source = [
    'export default {',
    '  id: \'demo\',',
    '  models: [',
    '    {',
    '      id: \'gpt-6.1-terra\',',
    '    },',
    '  ],',
    '}',
  ].join('\n')

  it('puts the entry first in the models array', () => {
    const result = insertCuratedEntryFirst(source, '    {\n    },')

    expect(result.split('\n').slice(2, 6)).toEqual([
      '  models: [',
      '    {',
      '    },',
      '    {',
    ])
  })

  it('throws without exactly one models array', () => {
    expect(() => {
      insertCuratedEntryFirst('export default {}', '    {},')
    }).toThrow('Expected one "  models: [" line, found 0.')
  })
})

describe('formatNewFamilyDraftsReport', () => {
  it('says when nothing was drafted', () => {
    expect(formatNewFamilyDraftsReport({ drafts: [], skipped: [] }))
      .toBe('No new-family draft entries this run.')
  })

  it('lists drafts and skipped ids', () => {
    const report = formatNewFamilyDraftsReport({
      drafts: [{
        providerId: 'openai',
        modelId: 'gpt-7-nova',
        name: 'GPT-7 Nova',
        releaseDate: '2026-12-01',
        cost: { input: 1.25, output: 10 },
        templateId: 'gpt-6.1-terra',
      }],
      skipped: [{
        providerId: 'openai',
        id: 'gpt-7-mira',
        reason: 'over the limit of 3 drafts a run',
      }],
    })

    expect(report).toBe([
      'Drafted 1 new model entry:',
      '  - openai/gpt-7-nova (GPT-7 Nova, released 2026-12-01, '
      + '$1.25 / $10 per 1M; tools and reasoning copied from gpt-6.1-terra)',
      '',
      'Not drafted (still in the unreviewed list):',
      '  - openai/gpt-7-mira (over the limit of 3 drafts a run)',
    ].join('\n'))
  })
})

describe('drafting against the real catalog files', () => {
  const curatedProviders = [
    anthropic,
    google,
    openai,
    xai,
    deepseek,
    moonshotai,
  ]
  const reasoningSpec = readFileSync(
    join(repositoryRoot, 'tests/unit/providers/reasoning-control-state.spec.ts'),
    'utf8',
  )

  it.each(curatedProviders.map(entry => [entry.id, entry]))(
    '%s takes a draft as its first entry',
    (providerId, curatedProvider) => {
      const source = readFileSync(
        join(repositoryRoot, `providers/${providerId}.ts`),
        'utf8',
      )
      const template = curatedProvider.models.find(isDraftTemplate)!
      const result = insertCuratedEntryFirst(
        source,
        renderCuratedEntry({ id: 'draft-model-1', template }),
      )

      expect(result).toContain(
        '  models: [\n    {\n      id: \'draft-model-1\',',
      )
    },
  )

  it('can audit a draft of every curated model that cannot disable '
    + 'reasoning', () => {
    const templates = curatedProviders.flatMap((curatedProvider) => {
      return curatedProvider.models.filter((model) => {
        return isDraftTemplate(model)
          && model.reasoning?.mode === 'levels'
          && model.reasoning.cannotDisable
      })
    })

    expect(templates.length).toBeGreaterThan(0)

    for (const template of templates) {
      const result = insertAuditedCannotDisableEntry(
        reasoningSpec,
        template.id,
        `${template.id}-draft`,
      )

      expect(result).toContain(`  '${template.id}-draft': `)
    }
  })
})
