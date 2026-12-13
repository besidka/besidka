import { describe, expect, it } from 'vitest'
import xai from '../../../providers/xai'
import { providers } from '../../../providers'
import snapshot from '../../../providers/data/models-dev-snapshot.json'
import { parseModelFamily } from '../../../scripts/detect-model-successors.mjs'

const expectedModelIds = [
  'grok-4.20-0309-non-reasoning',
  'grok-4.20-0309-reasoning',
  'grok-4.20-multi-agent-0309',
  'grok-4.7',
  'grok-4.6',
  'grok-4.5',
  'grok-4.3',
  'grok-build-0.1',
  'grok-imagine-image-2.0',
  'grok-imagine-image',
]

const expectedToolsById: Record<string, string[]> = {
  'grok-4.20-0309-non-reasoning': ['web_search'],
  'grok-4.20-0309-reasoning': ['web_search'],
  'grok-4.20-multi-agent-0309': [],
  'grok-4.7': ['web_search'],
  'grok-4.6': ['web_search'],
  'grok-4.5': ['web_search'],
  'grok-4.3': ['web_search'],
  'grok-build-0.1': ['web_search'],
  'grok-imagine-image-2.0': [],
  'grok-imagine-image': [],
}

describe('curated xai provider', () => {
  it('curates exactly the expected models', () => {
    const ids = xai.models.map(model => model.id)

    expect(xai.models).toHaveLength(expectedModelIds.length)
    expect(new Set(ids)).toEqual(new Set(expectedModelIds))
  })

  it('lists the non-reasoning model first as the recommended default', () => {
    const [firstModel] = xai.models

    expect(firstModel?.reasoning).toBeUndefined()
    expect(firstModel?.reasoningAlwaysOn).toBeFalsy()
    expect(parseModelFamily(firstModel!.id)?.family)
      .toBe('grok-{v}-non-reasoning')
  })

  it('has no model marked as the app-wide default', () => {
    for (const model of xai.models) {
      expect(model.default).toBeFalsy()
    }
  })

  it('marks exactly one model for project memory', () => {
    const projectMemoryIds = xai.models
      .filter(model => model.forProjectMemory)
      .map(model => model.id)

    expect(projectMemoryIds).toEqual(['grok-4.20-0309-non-reasoning'])
  })

  it('keeps image models at the tail, each controlled by the cheapest '
    + 'non-reasoning chat model, with no default tools', () => {
    const imageModelIds = ['grok-imagine-image-2.0', 'grok-imagine-image']
    const modelsWithImageGeneration = xai.models.filter((model) => {
      return model.imageGeneration !== undefined
    })

    expect(modelsWithImageGeneration.map(model => model.id))
      .toEqual(imageModelIds)
    expect(xai.models.slice(-imageModelIds.length).map(model => model.id))
      .toEqual(imageModelIds)

    for (const model of modelsWithImageGeneration) {
      expect(model.imageGeneration?.controllerModel)
        .toBe('grok-4.20-0309-non-reasoning')
      expect(xai.models.map(candidate => candidate.id))
        .toContain(model.imageGeneration?.controllerModel)
      expect(model.tools).toEqual([])
    }
  })

  it('has no model configured as a deep-research agent', () => {
    for (const model of xai.models) {
      expect(model.research).toBeUndefined()
    }
  })

  it('gives each model the tools it is entitled to', () => {
    for (const model of xai.models) {
      expect(model.tools).toEqual(expectedToolsById[model.id])
    }
  })

  it('gives grok-4.6, grok-4.5, grok-4.3 and '
    + 'grok-4.20-multi-agent-0309 adjustable reasoning levels', () => {
    const leveledIds = [
      'grok-4.6',
      'grok-4.5',
      'grok-4.3',
      'grok-4.20-multi-agent-0309',
    ]

    for (const id of leveledIds) {
      const model = xai.models.find(candidate => candidate.id === id)

      expect(model?.reasoning).toEqual(expect.objectContaining({
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
      }))
    }
  })

  it('marks grok-4.7, grok-4.6 and grok-4.5 as unable to disable '
    + 'reasoning with a high default, and keeps off for grok-4.3', () => {
    for (const id of ['grok-4.7', 'grok-4.6', 'grok-4.5']) {
      const model = xai.models.find(candidate => candidate.id === id)

      expect(model?.reasoning).toEqual({
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
        cannotDisable: true,
        defaultLevel: 'high',
      })
    }

    const grok43 = xai.models.find(candidate => candidate.id === 'grok-4.3')

    expect(grok43?.reasoning).toEqual({
      mode: 'levels',
      levels: ['low', 'medium', 'high'],
    })
  })

  it('marks grok-4.20-0309-reasoning and grok-build-0.1 as always-on '
    + 'reasoning rather than toggleable or leveled', () => {
    const alwaysOnIds = ['grok-4.20-0309-reasoning', 'grok-build-0.1']

    for (const id of alwaysOnIds) {
      const model = xai.models.find(candidate => candidate.id === id)

      expect(model?.reasoningAlwaysOn).toBe(true)
      expect(model?.reasoning).toBeUndefined()
    }
  })

  it('gives grok-4.20-0309-non-reasoning neither adjustable reasoning '
    + 'levels nor always-on reasoning', () => {
    const model = xai.models.find((candidate) => {
      return candidate.id === 'grok-4.20-0309-non-reasoning'
    })

    expect(model?.reasoning).toBeUndefined()
    expect(model?.reasoningAlwaysOn).toBeUndefined()
  })

  it('orders the grok-{v} family newest-first', () => {
    const familyIds = ['grok-4.6', 'grok-4.5', 'grok-4.3']

    for (const id of familyIds) {
      expect(parseModelFamily(id)?.family).toBe('grok-{v}')
    }

    const indexes = familyIds.map((id) => {
      return xai.models.findIndex(model => model.id === id)
    })

    expect(indexes).toEqual([...indexes].sort((a, b) => a - b))
  })

  it('has a models.dev snapshot entry for every curated id except the '
    + 'exempt image and retired models', () => {
    const snapshotIds = Object.keys(snapshot)
    const exemptImageModelIds = [
      'grok-imagine-image-2.0',
      'grok-imagine-image',
      'grok-build-0.1',
    ]
    const idsWithSnapshotEntries = expectedModelIds.filter((id) => {
      return !exemptImageModelIds.includes(id)
    })

    for (const id of idsWithSnapshotEntries) {
      expect(snapshotIds).toContain(id)
    }

    for (const id of exemptImageModelIds) {
      expect(snapshotIds).not.toContain(id)
    }
  })

  it('fully hand-curates grok-imagine-image-2.0 since it has no '
    + 'models.dev snapshot entry', () => {
    const model = xai.models.find((candidate) => {
      return candidate.id === 'grok-imagine-image-2.0'
    })

    expect(model?.name).toBe('Grok Imagine Image 2.0')
    expect(model?.description).toBeTruthy()
    expect(model?.contextLength).toBe(64_000)
    expect(model?.maxOutputTokens).toBe(0)
    expect(model?.modalities).toEqual({
      input: ['text', 'image', 'pdf'],
      output: ['image'],
    })
  })

  it('excludes pdf input at provider level, because the xAI Responses '
    + 'API only accepts non-image files by URL or Files API reference', () => {
    expect(xai.excludedInputModalities).toEqual(['pdf'])
  })

  it('never advertises pdf input on any merged xAI model', () => {
    const mergedXai = providers.find(provider => provider.id === 'xai')

    expect(mergedXai?.models.length).toBe(expectedModelIds.length)

    for (const model of mergedXai?.models ?? []) {
      expect(model.modalities.input).not.toContain('pdf')
    }
  })

  it('fully hand-curates grok-imagine-image since models.dev lists it '
    + 'without a cost block', () => {
    const model = xai.models.find((candidate) => {
      return candidate.id === 'grok-imagine-image'
    })

    expect(model?.name).toBe('Grok Imagine Image')
    expect(model?.description).toBeTruthy()
    expect(model?.price.display).toBe('$0.02 / image')
    expect(model?.modalities?.output).toEqual(['image'])
    expect(model?.toolCall).toBe(false)
  })
})
