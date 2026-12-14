import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  VOICE_INPUT_LANGUAGE_ACTION,
  buildVoiceInputLanguageEvent,
  shipVoiceInputLanguageStat,
  toHourTimestamp,
} from '~~/server/utils/voice-input/language-stats'

const mocks = vi.hoisted(() => ({
  shipWideEventToAxiom: vi.fn(),
}))

vi.mock('~~/server/utils/evlog-drains', () => ({
  shipWideEventToAxiom: mocks.shipWideEventToAxiom,
}))

const stat = {
  language: 'pl',
  languageSource: 'hint' as const,
  model: 'gpt-transcribe',
  provider: 'openai',
  seconds: 4.5,
  characters: 62,
}

describe('toHourTimestamp', () => {
  it('rounds down to the start of the UTC hour', () => {
    expect(toHourTimestamp(new Date('2026-12-14T13:47:59.321Z')))
      .toBe('2026-12-14T13:00:00.000Z')
  })

  it('does not mutate the date it receives', () => {
    const now = new Date('2026-12-14T13:47:59.321Z')

    toHourTimestamp(now)

    expect(now.toISOString()).toBe('2026-12-14T13:47:59.321Z')
  })
})

describe('buildVoiceInputLanguageEvent', () => {
  it('ships the language statistic with an hour rounded time', () => {
    const event = buildVoiceInputLanguageEvent(
      stat,
      new Date('2026-12-14T09:59:59.999Z'),
    ) as unknown as Record<string, any>

    expect(event.timestamp).toBe('2026-12-14T09:00:00.000Z')
    expect(event.action).toBe(VOICE_INPUT_LANGUAGE_ACTION)
    expect(event.level).toBe('info')
    expect(event.attributes.voiceInputLanguage).toEqual({
      language: 'pl',
      languageSource: 'hint',
      model: 'gpt-transcribe',
      provider: 'openai',
      seconds: 4.5,
      characters: 62,
    })
  })

  it('uses "unknown" for a missing language', () => {
    const event = buildVoiceInputLanguageEvent(
      { ...stat, language: null },
    ) as unknown as Record<string, any>

    expect(event.attributes.voiceInputLanguage.language).toBe('unknown')
  })

  it('carries no user, chat, request, session, ip or text fields', () => {
    const event = buildVoiceInputLanguageEvent(
      stat,
    ) as unknown as Record<string, unknown>
    const forbidden = [
      'userId',
      'user',
      'chatId',
      'chat',
      'requestId',
      'sessionId',
      'ip',
      'userAgent',
      'text',
      'transcript',
      'context',
      'dictationId',
      'path',
      'method',
    ]

    for (const key of forbidden) {
      expect(event).not.toHaveProperty(key)
    }

    expect(Object.keys(event.attributes as object)).toEqual([
      'voiceInputLanguage',
    ])
    expect(Object.keys(
      (event.attributes as Record<string, object>).voiceInputLanguage!,
    ).sort()).toEqual([
      'characters',
      'language',
      'languageSource',
      'model',
      'provider',
      'seconds',
    ])
  })
})

describe('shipVoiceInputLanguageStat', () => {
  beforeEach(() => {
    mocks.shipWideEventToAxiom.mockReset()
  })

  it('ships one event through the Axiom helper and hands it to waitUntil', () => {
    const promise = Promise.resolve('shipped')
    const waitUntil = vi.fn()

    mocks.shipWideEventToAxiom.mockReturnValue(promise)

    shipVoiceInputLanguageStat(stat, waitUntil)

    expect(mocks.shipWideEventToAxiom).toHaveBeenCalledTimes(1)

    const shipped = mocks.shipWideEventToAxiom.mock.calls[0]![0]

    expect(shipped.action).toBe(VOICE_INPUT_LANGUAGE_ACTION)
    expect(shipped.timestamp).toMatch(/T\d{2}:00:00\.000Z$/)
    expect(waitUntil).toHaveBeenCalledTimes(1)
    expect(waitUntil.mock.calls[0]![0]).toBeInstanceOf(Promise)
  })

  it('swallows a drain failure', async () => {
    const waitUntil = vi.fn()

    mocks.shipWideEventToAxiom.mockRejectedValue(new Error('axiom down'))

    shipVoiceInputLanguageStat(stat, waitUntil)

    await expect(waitUntil.mock.calls[0]![0]).resolves.toBeUndefined()
  })

  it('works without a waitUntil', () => {
    mocks.shipWideEventToAxiom.mockResolvedValue(undefined)

    expect(() => shipVoiceInputLanguageStat(stat)).not.toThrow()
    expect(mocks.shipWideEventToAxiom).toHaveBeenCalledTimes(1)
  })
})
