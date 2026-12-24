import { afterEach, describe, expect, it, vi } from 'vitest'
import { providers } from '~~/providers'
import {
  resolveTranscriptionPerMinute,
} from '~~/providers/merge'
import {
  VOICE_INPUT_DIRECT_PROVIDER_IDS,
  computeVoiceInputCost,
  listTranscriptionModels,
  resolveVoiceInputModel,
} from '#shared/utils/voice-input'
import {
  GATEWAY_TRANSCRIPTION_MODELS,
} from '#shared/utils/voice-input-gateway-models'
import { gatewayIds } from '#shared/utils/gateways'

const entries = listTranscriptionModels(providers)

describe('transcription model catalog', () => {
  it('has models for every voice route', () => {
    for (const route of [...VOICE_INPUT_DIRECT_PROVIDER_IDS, ...gatewayIds]) {
      expect(entries.some((entry) => {
        return entry.route === route
      })).toBe(true)
    }
  })

  it('only exposes transcription models on voice input providers', () => {
    for (const provider of providers) {
      if ((VOICE_INPUT_DIRECT_PROVIDER_IDS as readonly string[])
        .includes(provider.id)) {
        continue
      }

      expect(provider.transcriptionModels ?? []).toEqual([])
    }
  })

  it('uses unique saved ids and unique model ids per route', () => {
    const ids = entries.map(entry => entry.id)
    const routeIds = entries.map(entry => `${entry.route}|${entry.model.id}`)

    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(routeIds).size).toBe(routeIds.length)
  })

  it('prefixes gateway entries with the gateway and keeps direct ids', () => {
    for (const entry of entries) {
      if (entry.gateway) {
        expect(entry.id).toBe(`${entry.gateway}:${entry.model.id}`)
        expect(entry.route).toBe(entry.gateway)
      } else {
        expect(entry.id).toBe(entry.model.id)
      }
    }
  })

  it('never lists a model a gateway has scheduled to shut down', () => {
    const excluded = [
      'openai/whisper-1',
      'openai/gpt-4o-transcribe',
      'openai/gpt-4o-mini-transcribe',
      'microsoft/mai-transcribe-1.5',
      'fish-audio/transcribe-2-pro',
      '@cf/openai/whisper-tiny-en',
    ]

    for (const models of Object.values(GATEWAY_TRANSCRIPTION_MODELS)) {
      for (const model of models) {
        expect(excluded).not.toContain(model.id)
        expect(model.default).toBeUndefined()
      }
    }
  })

  it('marks exactly one non deprecated default per direct provider', () => {
    for (const providerId of VOICE_INPUT_DIRECT_PROVIDER_IDS) {
      const defaults = entries.filter((entry) => {
        return entry.route === providerId && entry.model.default
      })

      expect(defaults).toHaveLength(1)
      expect(defaults[0]!.model.status).not.toBe('deprecated')
    }
  })

  it('names a supported replacement on the same route', () => {
    for (const entry of entries) {
      if (!entry.model.replacedBy) {
        continue
      }

      const replacement = entries.find((candidate) => {
        return candidate.route === entry.route
          && candidate.model.id === entry.model.replacedBy
      })

      expect(entry.model.retiredAt ?? entry.model.status).toBeDefined()
      expect(replacement, entry.id).toBeDefined()
      expect(replacement?.model.status).not.toBe('deprecated')
      expect(replacement?.model.retiredAt).toBeUndefined()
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
      expect(['broad', 'listed', 'unknown'])
        .toContain(model.languages.coverage)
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

describe('Fish Audio Transcribe 1 shutdown (BES-686)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  function resolveSaved(savedModelId: string) {
    return resolveVoiceInputModel(providers, savedModelId, () => true)?.id
  }

  it('is used until the last day before the shutdown', () => {
    vi.useFakeTimers({ now: new Date('2026-12-30T23:59:00Z') })

    for (const gateway of ['openrouter', 'vercel']) {
      expect(resolveSaved(`${gateway}:fish-audio/transcribe-1`))
        .toBe(`${gateway}:fish-audio/transcribe-1`)
    }
  })

  it('moves to the Pro model on OpenRouter and to nothing on Vercel', () => {
    vi.useFakeTimers({ now: new Date('2026-12-31T00:00:00Z') })

    expect(resolveSaved('openrouter:fish-audio/transcribe-1'))
      .toBe('openrouter:fish-audio/transcribe-1-pro')
    expect(resolveSaved('vercel:fish-audio/transcribe-1')).toBeUndefined()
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
