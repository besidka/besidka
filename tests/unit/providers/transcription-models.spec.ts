import { describe, expect, it } from 'vitest'
import { providers } from '~~/providers'
import {
  resolveTranscriptionPerMinute,
} from '~~/providers/merge'
import {
  VOICE_INPUT_PROVIDER_IDS,
  computeVoiceInputCost,
  listTranscriptionModels,
} from '#shared/utils/voice-input'

const entries = listTranscriptionModels(providers)

describe('transcription model catalog', () => {
  it('has models for every voice input provider', () => {
    for (const providerId of VOICE_INPUT_PROVIDER_IDS) {
      expect(entries.some((entry) => {
        return entry.provider === providerId
      })).toBe(true)
    }
  })

  it('only exposes transcription models on voice input providers', () => {
    for (const provider of providers) {
      if ((VOICE_INPUT_PROVIDER_IDS as readonly string[])
        .includes(provider.id)) {
        continue
      }

      expect(provider.transcriptionModels ?? []).toEqual([])
    }
  })

  it('uses unique model ids', () => {
    const ids = entries.map(entry => entry.model.id)

    expect(new Set(ids).size).toBe(ids.length)
  })

  it('marks exactly one non deprecated default per provider', () => {
    for (const providerId of VOICE_INPUT_PROVIDER_IDS) {
      const defaults = entries.filter((entry) => {
        return entry.provider === providerId && entry.model.default
      })

      expect(defaults).toHaveLength(1)
      expect(defaults[0]!.model.status).not.toBe('deprecated')
    }
  })

  it('has parseable positive prices with a display string', () => {
    for (const { model } of entries) {
      const perMinute = resolveTranscriptionPerMinute(model.price)

      expect(Number.isFinite(perMinute)).toBe(true)
      expect(perMinute).toBeGreaterThan(0)
      expect(model.price.display).toMatch(/\d/)

      if (model.price.unit === 'tokens') {
        expect(model.price.audioInputPerMillion).toBeGreaterThan(0)
        expect(model.price.textOutputPerMillion).toBeGreaterThan(0)
        expect(model.price.audioTokensPerSecond).toBeGreaterThan(0)
      } else {
        expect(model.price.perMinute).toBeGreaterThan(0)
      }
    }
  })

  it('keeps the token estimate close to the computed minute cost', () => {
    for (const { model } of entries) {
      if (model.price.unit !== 'tokens') {
        continue
      }

      const computed = computeVoiceInputCost(model, 60, 150)

      expect(computed).toBeGreaterThan(0)
      expect(model.price.estimatedPerMinute).toBeGreaterThan(computed / 3)
      expect(model.price.estimatedPerMinute).toBeLessThan(computed * 3)
    }
  })

  it('assigns a price tier from the per minute price', () => {
    for (const { model } of entries) {
      expect(['$', '$$', '$$$', '$$$+']).toContain(model.priceTier)
    }
  })

  it('declares a language shape on every model', () => {
    for (const { model } of entries) {
      expect(['broad', 'listed']).toContain(model.languages.coverage)
      expect(typeof model.languages.autoDetect).toBe('boolean')
      expect(['none', 'single', 'multiple']).toContain(model.languages.hint)

      if (model.languages.coverage === 'listed') {
        expect(model.languages.codes?.length).toBeGreaterThan(0)
      }

      expect(typeof model.returnsLanguage).toBe('boolean')
    }
  })

  it('carries a price source URL and an ISO check date', () => {
    for (const { model } of entries) {
      expect(model.priceSource).toMatch(/^https:\/\//)
      expect(model.priceCheckedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(model.name.length).toBeGreaterThan(0)
      expect(model.description.length).toBeGreaterThan(0)
    }
  })
})

describe('resolveTranscriptionPerMinute', () => {
  it('reads the minute price or the token estimate', () => {
    expect(resolveTranscriptionPerMinute({
      unit: 'minute',
      perMinute: 0.006,
      display: '',
    })).toBe(0.006)
    expect(resolveTranscriptionPerMinute({
      unit: 'tokens',
      audioInputPerMillion: 1,
      textOutputPerMillion: 1,
      audioTokensPerSecond: 25,
      estimatedPerMinute: 0.004,
      display: '',
    })).toBe(0.004)
  })
})
