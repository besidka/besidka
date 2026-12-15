import { describe, expect, it } from 'vitest'
import qwen from '../../../providers/qwen'
import snapshot from '../../../providers/data/models-dev-snapshot.json'

const expectedModelIds = [
  'qwen3.7-plus',
  'qwen4-max',
  'qwen4-35b-a3b',
  'qwen3.7-max',
  'qwen3.7-flash',
  'qwen3.6-flash',
  'qwen3.8-max',
  'qwen3.8-flash',
  'qwen3.8-omni-flash',
  'qwen3.6-max-preview',
  'qwen3.6-plus',
  'qwen3.6-27b',
  'qwen3.6-35b-a3b',
  'qwen3.5-flash',
  'qwen3.5-plus',
  'qwen3.5-397b-a17b',
  'qwen3.5-122b-a10b',
  'qwen3.5-27b',
  'qwen3.5-35b-a3b',
  'qwen3-vl-plus',
  'qwen3-omni-flash',
  'qwen3-235b-a22b',
  'qwen3-32b',
  'qwen3-14b',
  'qwen3-8b',
  'qwen-plus',
  'qwen-flash',
  'qwen-turbo',
  'qwq-plus',
  'qvq-max',
  'qwen3-next-80b-a3b-thinking',
  'qwen3-vl-235b-a22b',
  'qwen3-vl-30b-a3b',
  'qwen3-max',
  'qwen3-next-80b-a3b-instruct',
  'qwen3-coder-plus',
  'qwen3-coder-flash',
  'qwen3-coder-480b-a35b-instruct',
  'qwen3-coder-30b-a3b-instruct',
  'qwen-max',
  'qwen-vl-max',
  'qwen-vl-plus',
  'qwen-vl-ocr',
  'qwen-plus-character-ja',
  'qwen-mt-plus',
  'qwen-mt-turbo',
  'qwen-omni-turbo',
  'qwen2-5-vl-72b-instruct',
  'qwen2-5-vl-7b-instruct',
  'qwen2-5-72b-instruct',
  'qwen2-5-32b-instruct',
  'qwen2-5-14b-instruct',
  'qwen2-5-7b-instruct',
]

const toggleReasoningIds = [
  'qwen3.7-plus',
  'qwen4-max',
  'qwen4-35b-a3b',
  'qwen3.7-max',
  'qwen3.7-flash',
  'qwen3.6-flash',
  'qwen3.6-max-preview',
  'qwen3.6-plus',
  'qwen3.6-27b',
  'qwen3.6-35b-a3b',
  'qwen3.5-flash',
  'qwen3.5-plus',
  'qwen3.5-397b-a17b',
  'qwen3.5-122b-a10b',
  'qwen3.5-27b',
  'qwen3.5-35b-a3b',
  'qwen3-vl-plus',
  'qwen3-omni-flash',
  'qwen3-235b-a22b',
  'qwen3-32b',
  'qwen3-14b',
  'qwen3-8b',
  'qwen-plus',
  'qwen-flash',
  'qwen-turbo',
]

const levelsReasoningIds = [
  'qwen3.8-max',
  'qwen3.8-flash',
  'qwen3.8-omni-flash',
]

const reasoningAlwaysOnIds = [
  'qwq-plus',
  'qvq-max',
  'qwen3-next-80b-a3b-thinking',
  'qwen3-vl-235b-a22b',
  'qwen3-vl-30b-a3b',
]

const noReasoningIds = [
  'qwen3-max',
  'qwen3-next-80b-a3b-instruct',
  'qwen3-coder-plus',
  'qwen3-coder-flash',
  'qwen3-coder-480b-a35b-instruct',
  'qwen3-coder-30b-a3b-instruct',
  'qwen-max',
  'qwen-vl-max',
  'qwen-vl-plus',
  'qwen-vl-ocr',
  'qwen-plus-character-ja',
  'qwen-mt-plus',
  'qwen-mt-turbo',
  'qwen-omni-turbo',
  'qwen2-5-vl-72b-instruct',
  'qwen2-5-vl-7b-instruct',
  'qwen2-5-72b-instruct',
  'qwen2-5-32b-instruct',
  'qwen2-5-14b-instruct',
  'qwen2-5-7b-instruct',
]

function findModel(id: string) {
  return qwen.models.find(model => model.id === id)
}

describe('curated qwen provider', () => {
  it('curates exactly the expected models', () => {
    const ids = qwen.models.map(model => model.id)

    expect(qwen.models).toHaveLength(expectedModelIds.length)
    expect(new Set(ids)).toEqual(new Set(expectedModelIds))
  })

  it('lists qwen3.7-plus first as the recommended default', () => {
    expect(qwen.models[0]?.id).toBe('qwen3.7-plus')
  })

  it('has no model marked as the app-wide default', () => {
    for (const model of qwen.models) {
      expect(model.default).toBeFalsy()
    }
  })

  it('marks exactly one model for project memory', () => {
    const projectMemoryIds = qwen.models
      .filter(model => model.forProjectMemory)
      .map(model => model.id)

    expect(projectMemoryIds).toEqual(['qwen3.8-flash'])
  })

  it('declares web search only on the models verified against DashScope\'s '
    + 'Singapore-region enable_search allowlist — every other model ships '
    + 'unverified-by-default', () => {
    const webSearchIds = new Set([
      'qwen3.7-plus',
      'qwen3.7-max',
      'qwen3.7-flash',
      'qwen3.8-omni-flash',
      'qwen3.6-flash',
      'qwen3.6-max-preview',
      'qwen3.6-plus',
      'qwen3.6-27b',
      'qwen3.6-35b-a3b',
      'qwen3.5-flash',
      'qwen3.5-plus',
      'qwen3.5-397b-a17b',
      'qwen3.5-122b-a10b',
      'qwen3.5-27b',
      'qwen3.5-35b-a3b',
      'qwen3-max',
    ])

    for (const model of qwen.models) {
      if (webSearchIds.has(model.id)) {
        expect(model.tools).toEqual(['web_search'])
      } else {
        expect(model.tools).toEqual([])
      }
    }
  })

  it('excludes Qwen3.8 max and flash from web search since their Chat '
    + 'Completions API does not support the agent search strategy', () => {
    expect(findModel('qwen3.8-max')?.tools).toEqual([])
    expect(findModel('qwen3.8-flash')?.tools).toEqual([])
  })

  it('excludes Qwen4 from web search: DashScope documents no agent search '
    + 'strategy for it on Chat Completions, only the Responses tool', () => {
    expect(findModel('qwen4-max')?.tools).toEqual([])
    expect(findModel('qwen4-35b-a3b')?.tools).toEqual([])
  })

  it('pins the Singapore list prices of both Qwen4 models', () => {
    expect(findModel('qwen4-max')?.pinnedCost).toEqual({
      input: 1.5,
      output: 4.5,
      cacheRead: 0.075,
      cacheWrite: 1.875,
    })
    expect(findModel('qwen4-35b-a3b')?.pinnedCost).toEqual({
      input: 0.06,
      output: 0.36,
      cacheRead: 0.003,
      cacheWrite: 0.075,
    })
  })

  it('keeps web search on qwen3.8-omni-flash, which documents the agent '
    + 'search strategy, and off for the other two omni models', () => {
    expect(findModel('qwen3.8-omni-flash')?.tools).toEqual(['web_search'])
    expect(findModel('qwen3-omni-flash')?.tools).toEqual([])
    expect(findModel('qwen-omni-turbo')?.tools).toEqual([])
  })

  it('has no model exposing image generation', () => {
    for (const model of qwen.models) {
      expect(model.tools).not.toContain('image_generation')
      expect(model.imageGeneration).toBeUndefined()
    }
  })

  it('has no model configured as a deep-research agent', () => {
    for (const model of qwen.models) {
      expect(model.research).toBeUndefined()
    }
  })

  it('gives every toggle-capable model a toggle-only reasoning capability',
    () => {
      for (const id of toggleReasoningIds) {
        const model = findModel(id)

        expect(model).toBeDefined()
        expect(model?.reasoning).toEqual({ mode: 'toggle' })
        expect(model?.reasoningAlwaysOn).toBeUndefined()
      }
    })

  it('curates qwen3.8-max, qwen3.8-flash and qwen3.8-omni-flash with '
    + 'effort levels, not a toggle, since they document reasoning_effort '
    + 'and no enable_thinking', () => {
    for (const id of levelsReasoningIds) {
      const model = findModel(id)

      expect(model).toBeDefined()
      expect(model?.reasoning).toEqual({
        mode: 'levels',
        levels: ['low', 'medium', 'high'],
      })
      expect(model?.reasoningAlwaysOn).toBeUndefined()
    }
  })

  it('marks every always-thinking model as reasoningAlwaysOn with no '
    + 'reasoning object', () => {
    for (const id of reasoningAlwaysOnIds) {
      const model = findModel(id)

      expect(model).toBeDefined()
      expect(model?.reasoningAlwaysOn).toBe(true)
      expect(model?.reasoning).toBeUndefined()
    }
  })

  it('gives every non-reasoning model no reasoning field at all', () => {
    for (const id of noReasoningIds) {
      const model = findModel(id)

      expect(model).toBeDefined()
      expect(model?.reasoning).toBeUndefined()
      expect(model?.reasoningAlwaysOn).toBeUndefined()
    }
  })

  it('partitions every curated model into exactly one of the four '
    + 'reasoning groups', () => {
    expect(toggleReasoningIds).toHaveLength(25)
    expect(levelsReasoningIds).toHaveLength(3)
    expect(reasoningAlwaysOnIds).toHaveLength(5)
    expect(noReasoningIds).toHaveLength(20)

    const union = new Set([
      ...toggleReasoningIds,
      ...levelsReasoningIds,
      ...reasoningAlwaysOnIds,
      ...noReasoningIds,
    ])

    expect(union).toEqual(new Set(expectedModelIds))
  })

  it('points the models.dev lookup at the "alibaba" catalog key', () => {
    expect(qwen.modelsDevKey).toBe('alibaba')
  })

  it('never curates Alibaba-hosted third-party model ids, which would '
    + 'collide in the flat, provider-less id keyspace getModel() scans', () => {
    const ids = qwen.models.map(model => model.id)

    expect(ids).not.toContain('deepseek-v4-flash-0731')
    expect(ids).not.toContain('glm-5.2')
    expect(ids).not.toContain('kimi-k3')
  })

  it('never curates a model that outputs audio or video', () => {
    for (const model of qwen.models) {
      if (model.status === 'deprecated') {
        continue
      }

      const outputModalities = model.modalities?.output ?? []

      expect(outputModalities).not.toContain('audio')
      expect(outputModalities).not.toContain('video')
    }
  })

  it('never curates a realtime, ASR, livetranslate or audio-only model',
    () => {
      const unsupportedIdPattern = /realtime|asr|livetranslate|tts|audio/i

      for (const model of qwen.models) {
        expect(model.id).not.toMatch(unsupportedIdPattern)
      }
    })

  it('curates the three text-chat omni models, since DashScope audio output '
    + 'is opt-in and this app only streams text', () => {
    const omniIds = qwen.models
      .map(model => model.id)
      .filter(id => id.includes('omni'))

    expect(new Set(omniIds)).toEqual(new Set([
      'qwen3.8-omni-flash',
      'qwen3-omni-flash',
      'qwen-omni-turbo',
    ]))
  })

  it('does not curate the retired qwen2.5 omni model', () => {
    const ids = qwen.models.map(model => model.id)

    expect(ids).not.toContain('qwen2-5-omni-7b')
    expect(ids).not.toContain('qwen2.5-omni-7b')
  })

  it('has a models.dev snapshot entry for every curated id except the '
    + 'exempt flash and retired models', () => {
    const exemptIds = [
      'qwen3.7-flash',
      'qwen3.5-flash',
      'qwen3.6-max-preview',
      'qwen3-235b-a22b',
      'qwen3-32b',
      'qwen3-14b',
      'qwen3-8b',
      'qwen-turbo',
      'qwq-plus',
      'qvq-max',
      'qwen3-next-80b-a3b-thinking',
      'qwen3-vl-235b-a22b',
      'qwen3-max',
      'qwen3-next-80b-a3b-instruct',
      'qwen3-coder-plus',
      'qwen3-coder-480b-a35b-instruct',
      'qwen3-coder-30b-a3b-instruct',
      'qwen-vl-max',
      'qwen-vl-plus',
      'qwen-mt-turbo',
      'qwen-omni-turbo',
      'qwen2-5-vl-72b-instruct',
      'qwen2-5-vl-7b-instruct',
      'qwen2-5-72b-instruct',
      'qwen2-5-32b-instruct',
      'qwen2-5-14b-instruct',
      'qwen2-5-7b-instruct',
    ]
    const snapshotIds = Object.keys(snapshot)
    const idsWithSnapshotEntries = expectedModelIds.filter((id) => {
      return !exemptIds.includes(id)
    })

    for (const id of idsWithSnapshotEntries) {
      expect(snapshotIds).toContain(id)
    }

    for (const id of exemptIds) {
      expect(snapshotIds).not.toContain(id)
    }
  })

  it('fully hand-curates qwen3.7-flash and qwen3.5-flash since models.dev '
    + 'does not yet track them under the international "alibaba" key',
  () => {
    const qwen37Flash = findModel('qwen3.7-flash')

    expect(qwen37Flash?.name).toBe('Qwen3.7 Flash')
    expect(qwen37Flash?.description).toBeTruthy()
    expect(qwen37Flash?.contextLength).toBe(1_000_000)
    expect(qwen37Flash?.maxOutputTokens).toBe(131_072)
    expect(qwen37Flash?.modalities).toEqual({
      input: ['text', 'image', 'video'],
      output: ['text'],
    })

    const qwen35Flash = findModel('qwen3.5-flash')

    expect(qwen35Flash?.name).toBe('Qwen3.5 Flash')
    expect(qwen35Flash?.description).toBeTruthy()
    expect(qwen35Flash?.contextLength).toBe(1_000_000)
    expect(qwen35Flash?.maxOutputTokens).toBe(65_536)
    expect(qwen35Flash?.modalities).toEqual({
      input: ['text', 'image', 'video'],
      output: ['text'],
    })
  })
})
