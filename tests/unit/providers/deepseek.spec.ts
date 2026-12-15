import { describe, expect, it } from 'vitest'
import { providers } from '../../../providers'
import deepseek from '../../../providers/deepseek'
import snapshot from '../../../providers/data/models-dev-snapshot.json'

const expectedModelIds = [
  'deepseek-flash',
  'deepseek-v4-pro',
]

describe('curated deepseek provider', () => {
  it('curates exactly the expected models', () => {
    const ids = deepseek.models.map(model => model.id)

    expect(deepseek.models).toHaveLength(expectedModelIds.length)
    expect(new Set(ids)).toEqual(new Set(expectedModelIds))
  })

  it('lists deepseek-flash first as the recommended default', () => {
    expect(deepseek.models[0]?.id).toBe('deepseek-flash')
  })

  it('names deepseek-flash without a dated checkpoint suffix', () => {
    const flash = deepseek.models.find((model) => {
      return model.id === 'deepseek-flash'
    })

    expect(flash?.name).toBe('DeepSeek V4.1 Flash')
    expect(flash?.description).not.toMatch(/\d{4}|update/i)
    expect(flash?.releaseDate).toBeUndefined()
  })

  it('shows the 1214 checkpoint as the latest update', () => {
    const flash = providers
      .find((provider) => {
        return provider.id === 'deepseek'
      })
      ?.models.find((model) => {
        return model.id === 'deepseek-flash'
      })

    expect(flash?.releaseDate)
      .toBe(snapshot['deepseek-flash'].firstReleaseDate)
    expect(flash?.updatedOn).toBe(snapshot['deepseek-flash'].releaseDate)
  })

  it('has no model marked as the app-wide default', () => {
    for (const model of deepseek.models) {
      expect(model.default).toBeFalsy()
    }
  })

  it('marks exactly one model for project memory', () => {
    const projectMemoryIds = deepseek.models
      .filter(model => model.forProjectMemory)
      .map(model => model.id)

    expect(projectMemoryIds).toEqual(['deepseek-flash'])
  })

  it('exposes only web_search on every model', () => {
    for (const model of deepseek.models) {
      expect(model.tools).toEqual(['web_search'])
      expect(model.imageGeneration).toBeUndefined()
    }
  })

  it('has no model configured as a deep-research agent', () => {
    for (const model of deepseek.models) {
      expect(model.research).toBeUndefined()
    }
  })

  it('gives every curated model low/high effort levels that can be '
    + 'disabled', () => {
    for (const model of deepseek.models) {
      expect(model.reasoning).toEqual({
        mode: 'levels',
        levels: ['low', 'high'],
      })
    }
  })

  it('no longer curates the retired deepseek-chat/deepseek-reasoner aliases', () => {
    const ids = deepseek.models.map(model => model.id)

    expect(ids).not.toContain('deepseek-chat')
    expect(ids).not.toContain('deepseek-reasoner')
  })

  it('has a models.dev snapshot entry for every curated id', () => {
    const snapshotIds = Object.keys(snapshot)

    for (const id of expectedModelIds) {
      expect(snapshotIds).toContain(id)
    }
  })
})
