import { describe, expect, it, vi } from 'vitest'
import {
  VOICE_INPUT_LANGUAGE_ACTION,
  VOICE_INPUT_LANGUAGE_TTL_SECONDS,
  buildVoiceInputLanguageEvent,
  collectVoiceInputLanguageTotals,
  recordVoiceInputLanguage,
  shipVoiceInputLanguageTotals,
  toUtcDay,
} from '~~/server/utils/voice-input/language-stats'

vi.mock('~~/server/utils/evlog-drains', () => ({
  shipWideEventToAxiom: vi.fn(),
}))

const stat = {
  language: 'pl',
  languageSource: 'hint' as const,
  model: 'gpt-transcribe',
  provider: 'openai',
  seconds: 4.567,
  characters: 62,
}

interface StoredKey {
  name: string
  metadata?: unknown
}

function createKv() {
  const keys: StoredKey[] = []
  const values = new Map<string, string>()
  const kv = {
    keys,
    values,
    put: vi.fn(async (
      name: string,
      value: string,
      options?: { metadata?: unknown },
    ) => {
      keys.push({ name, metadata: options?.metadata })
      values.set(name, value)
    }),
    get: vi.fn(async (name: string) => {
      return values.get(name) ?? null
    }),
    list: vi.fn(async (options: {
      prefix: string
      cursor?: string
    }) => {
      const matching = keys.filter((key) => {
        return key.name.startsWith(options.prefix)
      })
      const start = options.cursor ? Number(options.cursor) : 0
      const page = matching.slice(start, start + 2)
      const next = start + 2

      return {
        keys: page,
        list_complete: next >= matching.length,
        cursor: String(next),
      }
    }),
  }

  return kv
}

describe('toUtcDay', () => {
  it('returns the UTC calendar day', () => {
    expect(toUtcDay(new Date('2026-12-14T23:59:59.000Z')))
      .toBe('2026-12-14')
  })
})

describe('recordVoiceInputLanguage', () => {
  it('stores one random key per phrase under the day, with no ids', () => {
    const kv = createKv()
    const waitUntil = vi.fn()

    recordVoiceInputLanguage(
      stat,
      waitUntil,
      kv as never,
      new Date('2026-12-14T13:47:59.321Z'),
    )

    expect(waitUntil).toHaveBeenCalledTimes(1)
    expect(kv.put).toHaveBeenCalledTimes(1)

    const [name, value, options] = kv.put.mock.calls[0]!

    expect(name).toMatch(/^voice-lang:2026-12-14:[0-9a-f-]{36}$/)
    expect(value).toBe('')
    expect(options).toEqual({
      metadata: {
        l: 'pl',
        s: 'hint',
        m: 'gpt-transcribe',
        p: 'openai',
        t: 4.57,
        c: 62,
      },
      expirationTtl: VOICE_INPUT_LANGUAGE_TTL_SECONDS,
    })
  })

  it('stores unknown when the provider did not detect a language', () => {
    const kv = createKv()

    recordVoiceInputLanguage(
      { ...stat, language: null },
      undefined,
      kv as never,
    )

    expect(
      (kv.put.mock.calls[0]![2] as { metadata: { l: string } }).metadata.l,
    ).toBe('unknown')
  })

  it('never throws when the KV write fails', async () => {
    const kv = {
      put: vi.fn(async () => {
        throw new Error('KV down')
      }),
    }
    const waitUntil = vi.fn()

    expect(() => {
      recordVoiceInputLanguage(stat, waitUntil, kv as never)
    }).not.toThrow()
    await expect(waitUntil.mock.calls[0]![0]).resolves.toBeUndefined()
  })
})

describe('collectVoiceInputLanguageTotals', () => {
  it('sums phrases by language, source, model and provider', async () => {
    const kv = createKv()
    const now = new Date('2026-12-13T10:00:00.000Z')

    recordVoiceInputLanguage(stat, undefined, kv as never, now)
    recordVoiceInputLanguage(
      { ...stat, seconds: 1.111, characters: 8 },
      undefined,
      kv as never,
      now,
    )
    recordVoiceInputLanguage(
      { ...stat, language: 'uk', languageSource: 'auto' },
      undefined,
      kv as never,
      now,
    )
    recordVoiceInputLanguage(
      stat,
      undefined,
      kv as never,
      new Date('2026-12-14T00:00:01.000Z'),
    )
    kv.keys.push({ name: 'voice-lang:2026-12-13:broken', metadata: null })

    const totals = await collectVoiceInputLanguageTotals(
      '2026-12-13',
      kv as never,
    )

    expect(totals).toEqual([
      {
        day: '2026-12-13',
        language: 'pl',
        languageSource: 'hint',
        model: 'gpt-transcribe',
        provider: 'openai',
        phrases: 2,
        seconds: 5.68,
        characters: 70,
      },
      {
        day: '2026-12-13',
        language: 'uk',
        languageSource: 'auto',
        model: 'gpt-transcribe',
        provider: 'openai',
        phrases: 1,
        seconds: 4.57,
        characters: 62,
      },
    ])
    expect(kv.list.mock.calls.length).toBeGreaterThan(1)
  })
})

describe('buildVoiceInputLanguageEvent', () => {
  it('builds a daily total event with the day as its time and no ids', () => {
    const event = buildVoiceInputLanguageEvent({
      day: '2026-12-13',
      language: 'pl',
      languageSource: 'hint',
      model: 'gpt-transcribe',
      provider: 'openai',
      phrases: 2,
      seconds: 5.68,
      characters: 70,
    }) as unknown as Record<string, unknown>

    expect(event.action).toBe(VOICE_INPUT_LANGUAGE_ACTION)
    expect(event.timestamp).toBe('2026-12-13T00:00:00.000Z')

    const serialized = JSON.stringify(event)

    for (const field of ['userId', 'requestId', 'dictationId', 'ip']) {
      expect(serialized).not.toContain(field)
    }
  })

  it('rounds the sums up so they do not match exact request lines', () => {
    const event = buildVoiceInputLanguageEvent({
      day: '2026-12-13',
      language: 'pl',
      languageSource: 'hint',
      model: 'gpt-transcribe',
      provider: 'openai',
      phrases: 6,
      seconds: 61.2,
      characters: 70,
    }) as unknown as {
      attributes: { voiceInputLanguage: Record<string, unknown> }
    }

    expect(event.attributes.voiceInputLanguage).toMatchObject({
      phrases: 10,
      seconds: 120,
      characters: 100,
    })
  })
})

describe('shipVoiceInputLanguageTotals', () => {
  it('ships each finished day once and marks it done', async () => {
    const kv = createKv()
    const shipWideEvent = vi.fn(async () => {
      return undefined
    })

    recordVoiceInputLanguage(
      stat,
      undefined,
      kv as never,
      new Date('2026-12-13T10:00:00.000Z'),
    )
    recordVoiceInputLanguage(
      stat,
      undefined,
      kv as never,
      new Date('2026-12-14T10:00:00.000Z'),
    )

    const now = new Date('2026-12-14T12:00:00.000Z')
    const first = await shipVoiceInputLanguageTotals({
      now,
      kv: kv as never,
      shipWideEvent: shipWideEvent as never,
    })

    expect(first).toEqual({
      days: ['2026-12-11', '2026-12-12', '2026-12-13'],
      events: 1,
    })
    expect(shipWideEvent).toHaveBeenCalledTimes(1)

    const second = await shipVoiceInputLanguageTotals({
      now,
      kv: kv as never,
      shipWideEvent: shipWideEvent as never,
    })

    expect(second).toEqual({ days: [], events: 0 })
    expect(shipWideEvent).toHaveBeenCalledTimes(1)
  })

  it('does not mark a day done when shipping fails', async () => {
    const kv = createKv()

    recordVoiceInputLanguage(
      stat,
      undefined,
      kv as never,
      new Date('2026-12-13T10:00:00.000Z'),
    )

    await expect(shipVoiceInputLanguageTotals({
      now: new Date('2026-12-14T12:00:00.000Z'),
      kv: kv as never,
      shipWideEvent: vi.fn(async () => {
        throw new Error('Axiom down')
      }) as never,
    })).rejects.toThrow('Axiom down')
    expect(kv.values.get('voice-lang-done:2026-12-13')).toBeUndefined()
  })
})
