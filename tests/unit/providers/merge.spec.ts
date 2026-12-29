import { describe, expect, it } from 'vitest'
import type {
  CuratedModel,
  ModelSnapshotEntry,
} from '../../../providers/merge'
import {
  formatPrice,
  mergeModelMetadata,
  mergeProvider,
  parseUpperBoundPrice,
} from '../../../providers/merge'
import { providers } from '../../../providers'
import anthropic from '../../../providers/anthropic'
import deepseek from '../../../providers/deepseek'
import google from '../../../providers/google'
import moonshotai from '../../../providers/moonshotai'
import openai from '../../../providers/openai'
import qwen from '../../../providers/qwen'
import xai from '../../../providers/xai'
import snapshot from '../../../providers/data/models-dev-snapshot.json'
import { getModelCostMap } from '../../../server/utils/ai/cost-map'
import {
  getImageGenerationCost,
} from '../../../server/utils/ai/image-generation-cost'
import { findActivePriceChange } from '../../../shared/utils/model-lifecycle'

const curatedProviderList = [
  anthropic,
  google,
  openai,
  xai,
  deepseek,
  moonshotai,
  qwen,
]

const snapshotEntry: ModelSnapshotEntry = {
  name: 'Fetched Name',
  description: 'Fetched description',
  limit: {
    context: 400_000,
    output: 128_000,
  },
  modalities: {
    input: ['text', 'image', 'pdf'],
    output: ['text'],
  },
  cost: {
    input: 1.25,
    output: 10,
  },
}

const chatModel: CuratedModel = {
  id: 'test-chat-model',
  price: {
    tokens: 1_000_000,
  },
  tools: ['web_search'],
  reasoning: {
    mode: 'levels',
    levels: ['low', 'high'],
  },
}

describe('mergeModelMetadata', () => {
  it('takes the input limit only when the provider has its own', () => {
    expect(mergeModelMetadata(chatModel, snapshotEntry))
      .not.toHaveProperty('maxInputTokens')
    expect(mergeModelMetadata(chatModel, {
      ...snapshotEntry,
      limit: { context: 400_000, input: 272_000, output: 128_000 },
    }).maxInputTokens).toBe(272_000)
  })

  it('takes objective metadata from the snapshot', () => {
    const model = mergeModelMetadata(chatModel, snapshotEntry)

    expect(model.name).toBe('Fetched Name')
    expect(model.description).toBe('Fetched description')
    expect(model.contextLength).toBe(400_000)
    expect(model.maxOutputTokens).toBe(128_000)
    expect(model.modalities).toEqual(snapshotEntry.modalities)
    expect(model.price.input).toBe('$1.25')
    expect(model.price.output).toBe('$10.00')
  })

  it('carries fetched cache prices as numbers at full precision', () => {
    const model = mergeModelMetadata(chatModel, {
      ...snapshotEntry,
      cost: { ...snapshotEntry.cost, cacheRead: 0.003, cacheWrite: 1.5625 },
    })

    expect(model.price.cacheRead).toBe(0.003)
    expect(model.price.cacheWrite).toBe(1.5625)
  })

  it('omits the cache price keys when the snapshot has none', () => {
    const model = mergeModelMetadata(chatModel, snapshotEntry)

    expect('cacheRead' in model.price).toBe(false)
    expect('cacheWrite' in model.price).toBe(false)
  })

  it('takes the release date from the snapshot', () => {
    const model = mergeModelMetadata(chatModel, {
      ...snapshotEntry,
      releaseDate: '2026-04-21',
    })

    expect(model.releaseDate).toBe('2026-04-21')
  })

  it('omits the release date key when the snapshot has none', () => {
    const model = mergeModelMetadata(chatModel, snapshotEntry)

    expect('releaseDate' in model).toBe(false)
  })

  it('keeps curated capabilities and the price token divisor', () => {
    const model = mergeModelMetadata(
      {
        ...chatModel,
        default: true,
        forProjectMemory: true,
      },
      snapshotEntry,
    )

    expect(model.tools).toEqual(['web_search'])
    expect(model.reasoning).toEqual({ mode: 'levels', levels: ['low', 'high'] })
    expect(model.default).toBe(true)
    expect(model.forProjectMemory).toBe(true)
    expect(model.price.tokens).toBe(1_000_000)
  })

  it('keeps the reasoningAlwaysOn flag when curated', () => {
    const model = mergeModelMetadata(
      { ...chatModel, reasoning: undefined, reasoningAlwaysOn: true },
      snapshotEntry,
    )

    expect(model.reasoningAlwaysOn).toBe(true)
  })

  it('omits the reasoningAlwaysOn key entirely when not curated', () => {
    const model = mergeModelMetadata(chatModel, snapshotEntry)

    expect('reasoningAlwaysOn' in model).toBe(false)
  })

  it('keeps curated name, description and price for research models', () => {
    const model = mergeModelMetadata(
      {
        ...chatModel,
        name: 'Curated Deep Research',
        description: 'Cited report for $1–3 per task',
        price: {
          tokens: 1_000_000,
          input: '$1–3 / task',
          output: '',
        },
        research: {
          tier: 'quick',
          assistModel: 'test-chat-model',
          costEstimate: '$1–3 / task',
          timeEstimate: 'under 20 min',
        },
      },
      snapshotEntry,
    )

    expect(model.name).toBe('Curated Deep Research')
    expect(model.description).toBe('Cited report for $1–3 per task')
    expect(model.price.input).toBe('$1–3 / task')
    expect(model.price.output).toBe('')
    expect(model.contextLength).toBe(400_000)
  })

  it('keeps the curated name when the fetched one is the bare model id', () => {
    const model = mergeModelMetadata(
      {
        ...chatModel,
        name: 'Test Chat Model',
      },
      {
        ...snapshotEntry,
        name: 'Test-Chat-Model',
      },
    )

    expect(model.name).toBe('Test Chat Model')
    expect(model.description).toBe('Fetched description')
  })

  it('keeps an explicit curated name over a distinct fetched name', () => {
    const model = mergeModelMetadata(
      {
        ...chatModel,
        name: 'Claude Haiku 4.5',
      },
      {
        ...snapshotEntry,
        name: 'Claude Haiku 4.5 (latest)',
      },
    )

    expect(model.name).toBe('Claude Haiku 4.5')
    expect(model.description).toBe('Fetched description')
  })

  it('keeps a curated description and release date over fetched ones', () => {
    const model = mergeModelMetadata(
      {
        ...chatModel,
        description: 'Curated alias description',
        releaseDate: '2026-09-10',
      },
      {
        ...snapshotEntry,
        description: 'December 14 update of the alias',
        releaseDate: '2026-12-14',
      },
    )

    expect(model.description).toBe('Curated alias description')
    expect(model.releaseDate).toBe('2026-09-10')
    expect(model.updatedOn).toBe('2026-12-14')
  })

  it('shows a remembered first release date with the newest as update', () => {
    const model = mergeModelMetadata(chatModel, {
      ...snapshotEntry,
      releaseDate: '2026-12-14',
      firstReleaseDate: '2026-09-10',
    })

    expect(model.releaseDate).toBe('2026-09-10')
    expect(model.updatedOn).toBe('2026-12-14')
  })

  it('sets no update date unless the fetched month is newer', () => {
    const model = mergeModelMetadata(
      { ...chatModel, releaseDate: '2026-09-10' },
      { ...snapshotEntry, releaseDate: '2026-09' },
    )

    expect(model.releaseDate).toBe('2026-09-10')
    expect('updatedOn' in model).toBe(false)
  })

  it('falls back to the fetched name when curated sets none', () => {
    const model = mergeModelMetadata(chatModel, {
      ...snapshotEntry,
      name: 'Fetched Only',
    })

    expect(model.name).toBe('Fetched Only')
  })

  it('keeps the curated per-image price display', () => {
    const model = mergeModelMetadata(
      {
        ...chatModel,
        price: {
          tokens: 1,
          display: '$0.039 / 1K image, plus input',
        },
        imageGeneration: {
          controllerModel: 'test-chat-model',
        },
      },
      snapshotEntry,
    )

    expect(model.price.display).toBe('$0.039 / 1K image, plus input')
    expect(model.price.tokens).toBe(1)
    expect(model.price.input).toBe('$1.25')
  })

  it('marks context-tiered pricing so the number reads as a floor', () => {
    const model = mergeModelMetadata(chatModel, {
      ...snapshotEntry,
      cost: {
        ...snapshotEntry.cost,
        longPrompt: [{ from: 200_000, input: 2.5, output: 15 }],
      },
    })

    expect(model.price.input).toBe('from $1.25')
    expect(model.price.output).toBe('from $10.00')
    expect(model.price.longPrompt).toEqual([
      { from: 200_000, inputFactor: 2, outputFactor: 1.5 },
    ])
  })

  it('falls back to a fully curated model without a snapshot entry', () => {
    const model = mergeModelMetadata(
      {
        ...chatModel,
        name: 'Curated Only',
        description: 'Not tracked by models.dev',
        contextLength: 200_000,
        maxOutputTokens: 100_000,
        releaseDate: '2025-11-18',
        status: 'deprecated',
        price: {
          tokens: 1_000_000,
          input: '$10.00',
          output: '$40.00',
        },
        modalities: {
          input: ['text'],
          output: ['text'],
        },
        toolCall: false,
      },
      undefined,
    )

    expect(model.name).toBe('Curated Only')
    expect(model.contextLength).toBe(200_000)
    expect(model.price.input).toBe('$10.00')
    expect(model.releaseDate).toBe('2025-11-18')
    expect(model.status).toBe('deprecated')
  })

  it('passes curated status and releaseDate through when there is no snapshot', () => {
    const withStatus = mergeModelMetadata(
      {
        ...chatModel,
        name: 'Retired Legacy',
        description: 'Curated after retirement',
        contextLength: 200_000,
        maxOutputTokens: 100_000,
        releaseDate: '2025-11-18',
        status: 'deprecated',
        modalities: {
          input: ['text'],
          output: ['text'],
        },
        toolCall: false,
      },
      undefined,
    )

    expect(withStatus.releaseDate).toBe('2025-11-18')
    expect(withStatus.status).toBe('deprecated')

    const withoutStatus = mergeModelMetadata(
      {
        ...chatModel,
        name: 'Exempt No Status',
        description: 'Curated, no status or date',
        contextLength: 200_000,
        maxOutputTokens: 100_000,
        modalities: {
          input: ['text'],
          output: ['text'],
        },
        toolCall: false,
      },
      undefined,
    )

    expect('releaseDate' in withoutStatus).toBe(false)
    expect('status' in withoutStatus).toBe(false)
  })

  it('passes curated retiredAt through both merge paths', () => {
    const snapshotBacked = mergeModelMetadata(
      {
        ...chatModel,
        retiredAt: '2027-05-07',
      },
      snapshotEntry,
    )

    expect(snapshotBacked.retiredAt).toBe('2027-05-07')

    const fullyCurated = mergeModelMetadata(
      {
        ...chatModel,
        name: 'Retired Legacy',
        description: 'Curated after retirement',
        contextLength: 200_000,
        maxOutputTokens: 100_000,
        status: 'deprecated',
        retiredAt: '2026-03-09',
        modalities: {
          input: ['text'],
          output: ['text'],
        },
        toolCall: false,
      },
      undefined,
    )

    expect(fullyCurated.retiredAt).toBe('2026-03-09')
  })

  it('passes curated replacedBy through both merge paths', () => {
    const snapshotBacked = mergeModelMetadata(
      {
        ...chatModel,
        status: 'deprecated',
        replacedBy: 'gpt-5',
      },
      snapshotEntry,
    )

    expect(snapshotBacked.replacedBy).toBe('gpt-5')

    const fullyCurated = mergeModelMetadata(
      {
        ...chatModel,
        name: 'Replaced Legacy',
        description: 'Curated after replacement',
        contextLength: 200_000,
        maxOutputTokens: 100_000,
        status: 'deprecated',
        replacedBy: 'gpt-5',
        modalities: {
          input: ['text'],
          output: ['text'],
        },
        toolCall: false,
      },
      undefined,
    )

    expect(fullyCurated.replacedBy).toBe('gpt-5')
  })

  it('omits retiredAt when curated sets none', () => {
    const model = mergeModelMetadata(chatModel, snapshotEntry)

    expect('retiredAt' in model).toBe(false)
  })

  it('lets a hand-set curated status outrank the fetched one', () => {
    const model = mergeModelMetadata(
      {
        ...chatModel,
        status: 'deprecated',
      },
      { ...snapshotEntry, status: 'beta' },
    )

    expect(model.status).toBe('deprecated')
  })

  it('lets curated status active drop a deprecated flag the provider does not confirm', () => {
    const model = mergeModelMetadata(
      {
        ...chatModel,
        status: 'active',
        retiredAt: '2027-01-14',
      },
      { ...snapshotEntry, status: 'deprecated' },
    )

    expect('status' in model).toBe(false)
    expect(model.retiredAt).toBe('2027-01-14')
  })

  it('never carries status active into a fully curated model', () => {
    const model = mergeModelMetadata(
      {
        ...chatModel,
        name: 'Exempt Active',
        description: 'Curated, active',
        contextLength: 200_000,
        maxOutputTokens: 100_000,
        modalities: {
          input: ['text'],
          output: ['text'],
        },
        toolCall: false,
        status: 'active',
      },
      undefined,
    )

    expect('status' in model).toBe(false)
  })

  it('still takes status from the snapshot when curated sets none', () => {
    const model = mergeModelMetadata(
      chatModel,
      { ...snapshotEntry, status: 'alpha' },
    )

    expect(model.status).toBe('alpha')
  })

  it('throws when a model has neither a snapshot entry nor full curation', () => {
    expect(() => mergeModelMetadata(chatModel, undefined))
      .toThrowError(/test-chat-model/)
  })

  it('takes toolCall from the snapshot over a curated value', () => {
    const model = mergeModelMetadata(
      { ...chatModel, toolCall: false },
      { ...snapshotEntry, toolCall: true },
    )

    expect(model.toolCall).toBe(true)
  })

  it('falls back to the curated toolCall when the snapshot omits it', () => {
    const model = mergeModelMetadata(
      { ...chatModel, toolCall: true },
      snapshotEntry,
    )

    expect(model.toolCall).toBe(true)
  })

  it('defaults toolCall to false when neither side sets it', () => {
    const model = mergeModelMetadata(chatModel, snapshotEntry)

    expect(model.toolCall).toBe(false)
  })

  it('throws when an exempt curated model omits toolCall', () => {
    expect(() => mergeModelMetadata(
      {
        ...chatModel,
        name: 'Curated Only',
        description: 'Not tracked by models.dev',
        contextLength: 200_000,
        maxOutputTokens: 100_000,
        modalities: {
          input: ['text'],
          output: ['text'],
        },
      },
      undefined,
    )).toThrowError(/test-chat-model/)
  })
})

describe('mergeProvider excludedInputModalities', () => {
  const fullyCuratedModel: CuratedModel = {
    id: 'fully-curated-model',
    name: 'Fully Curated',
    description: 'Curated description',
    contextLength: 64_000,
    maxOutputTokens: 0,
    modalities: {
      input: ['text', 'image', 'pdf'],
      output: ['image'],
    },
    toolCall: false,
    price: { tokens: 1 },
    tools: [],
  }

  it('removes excluded modalities from snapshot-backed models', () => {
    const provider = mergeProvider(
      {
        id: 'test',
        name: 'Test',
        excludedInputModalities: ['pdf'],
        models: [chatModel],
      },
      { [chatModel.id]: snapshotEntry },
    )

    expect(provider.models[0]?.modalities).toEqual({
      input: ['text', 'image'],
      output: ['text'],
    })
  })

  it('removes excluded modalities from fully curated models', () => {
    const provider = mergeProvider(
      {
        id: 'test',
        name: 'Test',
        excludedInputModalities: ['pdf'],
        models: [fullyCuratedModel],
      },
      {},
    )

    expect(provider.models[0]?.modalities.input).toEqual(['text', 'image'])
  })

  it('does not mutate the snapshot entry', () => {
    mergeProvider(
      {
        id: 'test',
        name: 'Test',
        excludedInputModalities: ['pdf'],
        models: [chatModel],
      },
      { [chatModel.id]: snapshotEntry },
    )

    expect(snapshotEntry.modalities.input).toEqual(['text', 'image', 'pdf'])
  })

  it('keeps snapshot modalities when nothing is excluded', () => {
    const provider = mergeProvider(
      { id: 'test', name: 'Test', models: [chatModel] },
      { [chatModel.id]: snapshotEntry },
    )

    expect(provider.models[0]?.modalities).toEqual(snapshotEntry.modalities)
  })
})

describe('mergeProvider impliedInputModalities', () => {
  const imageOnlySnapshotEntry = {
    ...snapshotEntry,
    modalities: { input: ['text', 'image'], output: ['text'] },
  }
  const textOnlySnapshotEntry = {
    ...snapshotEntry,
    modalities: { input: ['text'], output: ['text'] },
  }

  function mergeWithImplied(
    entry: typeof snapshotEntry,
    excludedInputModalities?: string[],
  ) {
    return mergeProvider(
      {
        id: 'test',
        name: 'Test',
        impliedInputModalities: { image: ['pdf'] },
        excludedInputModalities,
        models: [chatModel],
      },
      { [chatModel.id]: entry },
    ).models[0]!
  }

  it('adds the implied modality to a model whose input has the key', () => {
    expect(mergeWithImplied(imageOnlySnapshotEntry).modalities.input)
      .toEqual(['text', 'image', 'pdf'])
  })

  it('does not add it to a model without the key', () => {
    expect(mergeWithImplied(textOnlySnapshotEntry).modalities.input)
      .toEqual(['text'])
  })

  it('does not duplicate a modality the model already lists', () => {
    expect(mergeWithImplied(snapshotEntry).modalities.input)
      .toEqual(['text', 'image', 'pdf'])
  })

  it('applies exclusions after implied modalities', () => {
    expect(mergeWithImplied(imageOnlySnapshotEntry, ['pdf']).modalities.input)
      .toEqual(['text', 'image'])
  })

  it('does not mutate the snapshot entry', () => {
    mergeWithImplied(imageOnlySnapshotEntry)

    expect(imageOnlySnapshotEntry.modalities.input).toEqual(['text', 'image'])
  })
})

describe('OpenAI implied PDF input', () => {
  const openai = providers.find(provider => provider.id === 'openai')!

  it('gives every OpenAI model that reads images PDF input', () => {
    const imageModels = openai.models.filter((model) => {
      return model.modalities.input.includes('image')
    })

    expect(imageModels.length).toBeGreaterThan(0)

    for (const model of imageModels) {
      expect(model.modalities.input, model.id).toContain('pdf')
    }
  })

  it('keeps text-only OpenAI models without PDF input', () => {
    const textOnlyModels = openai.models.filter((model) => {
      return !model.modalities.input.includes('image')
    })

    for (const model of textOnlyModels) {
      expect(model.modalities.input, model.id).not.toContain('pdf')
    }
  })

  it('does not give xAI models PDF input', () => {
    const xai = providers.find(provider => provider.id === 'xai')!

    for (const model of xai.models) {
      expect(model.modalities.input, model.id).not.toContain('pdf')
    }
  })
})

describe('price tiers', () => {
  it.each([
    [0.05, '$'],
    [0.5, '$'],
    [0.75, '$$'],
    [2, '$$'],
    [2.5, '$$$'],
    [5, '$$$'],
    [12, '$$$+'],
  ])('maps $%s per million input tokens to %s', (input, tier) => {
    const model = mergeModelMetadata(chatModel, {
      ...snapshotEntry,
      cost: {
        input,
        output: input * 4,
      },
    })

    expect(model.priceTier).toBe(tier)
  })

  it.each([
    ['~$1 / task', '$$'],
    ['$1–3 / task', '$$$'],
    ['$3–7 / task', '$$$'],
    ['~$10 / task', '$$$+'],
  ])('maps the %s research estimate to %s', (costEstimate, tier) => {
    const model = mergeModelMetadata(
      {
        ...chatModel,
        research: {
          tier: 'quick',
          assistModel: 'test-chat-model',
          costEstimate,
          timeEstimate: 'under 20 min',
        },
      },
      snapshotEntry,
    )

    expect(model.priceTier).toBe(tier)
  })

  it.each([
    ['$0.0336 / 1K image, plus input', '$'],
    ['$0.039 / 1K image, plus input', '$'],
    ['$0.041–$0.053 / medium image, plus input', '$$'],
    ['$0.067 / 1K image, plus input', '$$'],
    ['$0.134 / 1K or 2K image, plus input', '$$$'],
  ])(
    'maps the per-image price display %s to %s regardless of per-token cost',
    (display, tier) => {
      const model = mergeModelMetadata(
        {
          ...chatModel,
          price: {
            tokens: 1,
            display,
          },
          imageGeneration: {
            controllerModel: 'test-chat-model',
          },
        },
        {
          ...snapshotEntry,
          cost: {
            input: 5,
            output: 30,
          },
        },
      )

      expect(model.priceTier).toBe(tier)
    },
  )

  it('ranks gpt-image-2 cheaper than Nano Banana Pro by per-image price', () => {
    const gptImage2 = mergeModelMetadata(
      {
        ...chatModel,
        price: {
          tokens: 1,
          display: '$0.041–$0.053 / medium image, plus input',
        },
        imageGeneration: {
          controllerModel: 'test-chat-model',
        },
      },
      {
        ...snapshotEntry,
        cost: {
          input: 5,
          output: 30,
        },
      },
    )
    const nanoBananaPro = mergeModelMetadata(
      {
        ...chatModel,
        price: {
          tokens: 1,
          display: '$0.134 / 1K or 2K image, plus input',
        },
        imageGeneration: {
          controllerModel: 'test-chat-model',
        },
      },
      {
        ...snapshotEntry,
        cost: {
          input: 2,
          output: 120,
        },
      },
    )

    expect(gptImage2.priceTier).toBe('$$')
    expect(nanoBananaPro.priceTier).toBe('$$$')
  })

  it('prefers the image costEstimate over the token price display', () => {
    const model = mergeModelMetadata(
      {
        ...chatModel,
        price: {
          tokens: 1,
          display: '$30 / 1M image output tokens, plus input',
        },
        imageGeneration: {
          controllerModel: 'test-chat-model',
          costEstimate: '~$0.010–$0.013 / medium image',
        },
      },
      {
        ...snapshotEntry,
        cost: {
          input: 5,
          output: 30,
        },
      },
    )

    expect(model.priceTier).toBe('$')
  })

  it('falls back to the price display without an image costEstimate', () => {
    const model = mergeModelMetadata(
      {
        ...chatModel,
        price: {
          tokens: 1,
          display: '$30 / 1M image output tokens, plus input',
        },
        imageGeneration: {
          controllerModel: 'test-chat-model',
        },
      },
      snapshotEntry,
    )

    expect(model.priceTier).toBe('$$$+')
  })

  it.each([
    'gpt-image-2.6-sunburst',
    'gpt-image-2.6-flare',
    'gpt-image-2.5-sunburst',
    'gpt-image-2.5-flare',
  ])('gives %s the cheap price tier', (modelId) => {
    const openai = providers.find((provider) => {
      return provider.id === 'openai'
    })
    const model = openai?.models.find((candidate) => {
      return candidate.id === modelId
    })

    expect(model?.priceTier).toBe('$')
  })

  it('keeps every image costEstimate upper bound equal to the square cost', () => {
    const imageModels = providers
      .flatMap((provider) => {
        return provider.models
      })
      .filter((model) => {
        return !!model.imageGeneration?.costEstimate
      })

    expect(imageModels.length).toBeGreaterThan(0)

    for (const model of imageModels) {
      const costEstimate = model.imageGeneration?.costEstimate ?? ''

      expect(parseUpperBoundPrice(costEstimate)).toBe(
        getImageGenerationCost(model.id, '1:1'),
      )
    }
  })
})

describe('gpt-image-2 price display', () => {
  it('spans the non-square to square medium image cost', () => {
    const gptImage2 = providers
      .flatMap((provider) => {
        return provider.models
      })
      .find((model) => {
        return model.id === 'gpt-image-2'
      })
    const [lowerBound, upperBound] = (
      gptImage2?.price.display?.match(/\$(\d+(?:\.\d+)?)/g) ?? []
    ).map((amount) => {
      return Number(amount.slice(1))
    })

    expect(lowerBound).toBe(getImageGenerationCost('gpt-image-2', '2:3'))
    expect(upperBound).toBe(getImageGenerationCost('gpt-image-2', '1:1'))
  })
})

describe('formatPrice', () => {
  it('keeps sub-cent precision instead of rounding to two decimals', () => {
    expect(formatPrice(0.075)).toBe('$0.075')
    expect(formatPrice(0.005)).toBe('$0.005')
    expect(formatPrice(0.3)).toBe('$0.30')
    expect(formatPrice(12)).toBe('$12.00')
  })
})

describe('merged catalog', () => {
  const snapshotEntries: Record<
    string,
    ModelSnapshotEntry['cost']
  > = Object.fromEntries(
    Object.entries(snapshot).map(([id, entry]) => {
      return [id, entry.cost]
    }),
  )

  it('bills every per-token model at its fetched or pinned cost', () => {
    const costMap = getModelCostMap()
    const pinnedCosts = Object.fromEntries(
      curatedProviderList.flatMap((provider) => {
        return provider.models
          .filter(model => model.pinnedCost)
          .map(model => [model.id, model.pinnedCost])
      }),
    )
    const activeCostChanges = Object.fromEntries(
      curatedProviderList.flatMap((provider) => {
        return provider.models.map((model) => {
          const change = findActivePriceChange(model.pinnedCostChanges)

          if (!change) {
            return [model.id, {}]
          }

          const { from: _from, ...changedCost } = change

          return [model.id, changedCost]
        })
      }),
    )

    for (const provider of providers) {
      for (const model of provider.models) {
        const cost = snapshotEntries[model.id]

        if (!cost || model.research || model.price.tokens !== 1_000_000) {
          continue
        }

        const { longPrompt: _longPrompt, ...baseCost } = cost

        expect(costMap[model.id]).toEqual({
          ...baseCost,
          ...pinnedCosts[model.id],
          ...activeCostChanges[model.id],
        })
      }
    }
  })

  it('carries a release date for snapshot-backed and curated-only models', () => {
    const curatedReleaseDates = new Map<string, string>()

    for (const curatedProvider of [
      anthropic, deepseek, google, moonshotai, openai, qwen, xai,
    ]) {
      for (const curatedModel of curatedProvider.models) {
        if ('releaseDate' in curatedModel && curatedModel.releaseDate) {
          curatedReleaseDates.set(curatedModel.id, curatedModel.releaseDate)
        }
      }
    }

    for (const provider of providers) {
      for (const model of provider.models) {
        const entry = snapshot[model.id as keyof typeof snapshot]

        if (!entry) {
          // Fully curated exempt models (e.g. deep-research ids, retired
          // legacy ids) may carry a curated releaseDate; if present it
          // must still be a valid date.
          if ('releaseDate' in model) {
            expect(model.releaseDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
          }

          continue
        }

        expect(model.releaseDate).toBe(
          curatedReleaseDates.get(model.id)
          ?? ('firstReleaseDate' in entry ? entry.firstReleaseDate : undefined)
          ?? entry.releaseDate,
        )
        expect(model.releaseDate).toMatch(/^\d{4}-\d{2}(-\d{2})?$/)
      }
    }
  })

  it('gives every model a complete, displayable shape', () => {
    for (const provider of providers) {
      for (const model of provider.models) {
        expect(model.name).toBeTruthy()
        expect(model.description).toBeTruthy()
        expect(model.priceTier).toMatch(/^\$+\+?$/)
        expect(model.modalities.input.length).toBeGreaterThan(0)
        expect(model.modalities.output.length).toBeGreaterThan(0)
      }
    }
  })

  it('never displays a models.dev alias-tracking suffix like "(latest)"', () => {
    for (const provider of providers) {
      for (const model of provider.models) {
        expect(model.name).not.toMatch(/\(latest\)/i)
      }
    }
  })

  it('marks every retiredAt date in valid YYYY-MM-DD format', () => {
    for (const provider of providers) {
      for (const model of provider.models) {
        if ('retiredAt' in model) {
          expect(model.retiredAt).toMatch(/^\d{4}-\d{2}-\d{2}$/)
        }
      }
    }
  })
})

describe('dated price changes', () => {
  it('lists each pinned change as a full price with its own tier', () => {
    const model = mergeModelMetadata({
      ...chatModel,
      pinnedCost: { input: 0.75, output: 3.75, cacheRead: 0.075 },
      pinnedCostChanges: [
        { from: '2027-06-01', input: 6 },
        { from: '2027-01-01', input: 1.5, output: 7.5, cacheRead: 0.15 },
      ],
    }, snapshotEntry)

    expect(model.price.input).toBe('$0.75')
    expect(model.priceTier).toBe('$$')
    expect(model.priceChanges).toEqual([
      {
        from: '2027-01-01',
        price: {
          tokens: 1_000_000,
          input: '$1.50',
          output: '$7.50',
          cacheRead: 0.15,
        },
        priceTier: '$$',
      },
      {
        from: '2027-06-01',
        price: {
          tokens: 1_000_000,
          input: '$6.00',
          output: '$3.75',
          cacheRead: 0.075,
        },
        priceTier: '$$$+',
      },
    ])
  })

  it('omits the key for a model without dated changes', () => {
    const model = mergeModelMetadata(chatModel, snapshotEntry)

    expect('priceChanges' in model).toBe(false)
  })

  it('writes every curated change date as a plain UTC day', () => {
    for (const curatedProvider of curatedProviderList) {
      for (const curatedModel of curatedProvider.models) {
        for (const change of curatedModel.pinnedCostChanges ?? []) {
          expect(change.from).toMatch(/^\d{4}-\d{2}-\d{2}$/)
        }
      }
    }
  })

  it('doubles the prices tied to Gemini 3.6 and 3.8 Flash on 2027-01-01', () => {
    const modelIds = [
      'gemini-2.5-pro',
      'gemini-3.6-flash',
      'gemini-3.7-flash',
      'gemini-3.8-flash',
    ]

    for (const modelId of modelIds) {
      const model = providers
        .flatMap(provider => provider.models)
        .find(entry => entry.id === modelId)

      expect(model?.price.input).toBe('$0.75')
      expect(model?.priceChanges).toEqual([
        expect.objectContaining({
          from: '2027-01-01',
          price: expect.objectContaining({
            input: '$1.50',
            output: '$7.50',
            cacheRead: 0.15,
          }),
        }),
      ])
    }
  })
})

describe('pinned costs', () => {
  it('lets a curated pinnedCost win over the fetched cost', () => {
    const model = mergeModelMetadata({
      ...chatModel,
      pinnedCost: { input: 0.4, output: 1.6 },
    }, {
      ...snapshotEntry,
      cost: { input: 0.276, output: 1.101, cacheRead: 0.03 },
    })

    expect(model.price.input).toBe('$0.40')
    expect(model.price.output).toBe('$1.60')
    expect(model.price.cacheRead).toBe(0.03)
    expect(model.priceTier).toBe('$')
  })

  it('keeps every pinned price when a refreshed snapshot changes it', () => {
    const refreshedSnapshot = Object.fromEntries(
      Object.entries(snapshot as Record<string, ModelSnapshotEntry>)
        .map(([id, entry]) => {
          return [id, {
            ...entry,
            cost: { input: 0.001, output: 0.002 },
          }]
        }),
    )
    for (const curatedProvider of curatedProviderList) {
      const merged = mergeProvider(curatedProvider, refreshedSnapshot)

      for (const curatedModel of curatedProvider.models) {
        if (!curatedModel.pinnedCost || !refreshedSnapshot[curatedModel.id]) {
          continue
        }

        const model = merged.models.find((candidate) => {
          return candidate.id === curatedModel.id
        })

        const tiered = Boolean(
          refreshedSnapshot[curatedModel.id]?.cost.longPrompt,
        )

        expect(model?.price.input).toBe(
          formatPrice(curatedModel.pinnedCost.input, tiered),
        )
        expect(model?.price.output).toBe(
          formatPrice(curatedModel.pinnedCost.output, tiered),
        )
      }
    }
  })

  it('pins the prices verified on provider pages', () => {
    const pinned = Object.fromEntries(
      curatedProviderList.flatMap((provider) => {
        return provider.models
          .filter(model => model.pinnedCost)
          .map(model => [model.id, model.pinnedCost])
      }),
    )

    expect(pinned['qwen3.7-plus']).toMatchObject({ input: 0.4, output: 1.6 })
    expect(pinned['qwen3.8-flash']).toMatchObject({
      input: 0.15,
      output: 0.47,
    })
    expect(pinned['gemini-3.1-flash-image']).toMatchObject({ output: 60 })
    expect(pinned['gemini-3.1-flash-lite-image']).toMatchObject({
      output: 30,
    })
    expect(pinned['gemini-3-pro-image']).toMatchObject({ output: 120 })
    expect(pinned['gemini-2.5-flash-image']).toMatchObject({ output: 30 })
    expect(pinned['gemini-3.5-flash-lite']).toEqual({
      input: 0.3,
      output: 2.5,
    })
  })
})
