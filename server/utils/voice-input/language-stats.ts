import type { KVNamespace } from '@cloudflare/workers-types'
import type { WideEvent } from 'evlog'
import { getEnvironment } from 'evlog'
import { shipWideEventToAxiom } from '~~/server/utils/evlog-drains'

export const VOICE_INPUT_LANGUAGE_ACTION = 'voice_input_language_daily'

export const VOICE_INPUT_LANGUAGE_KV_PREFIX = 'voice-lang'

const VOICE_INPUT_LANGUAGE_DONE_PREFIX = 'voice-lang-done'

export const VOICE_INPUT_LANGUAGE_TTL_SECONDS = 4 * 24 * 60 * 60

const VOICE_INPUT_LANGUAGE_DONE_TTL_SECONDS = 8 * 24 * 60 * 60

export const VOICE_INPUT_LANGUAGE_DAYS_BACK = 3

const MILLISECONDS_PER_DAY = 86_400_000

export const VOICE_INPUT_LANGUAGE_PHRASES_STEP = 5

export const VOICE_INPUT_LANGUAGE_SECONDS_STEP = 60

export const VOICE_INPUT_LANGUAGE_CHARACTERS_STEP = 100

export interface VoiceInputLanguageStat {
  language: string | null
  languageSource: 'auto' | 'hint'
  model: string
  provider: string
  seconds: number
  characters: number
}

interface VoiceInputLanguageRecord {
  l: string
  s: 'auto' | 'hint'
  m: string
  p: string
  t: number
  c: number
}

export interface VoiceInputLanguageTotal {
  day: string
  language: string
  languageSource: 'auto' | 'hint'
  model: string
  provider: string
  phrases: number
  seconds: number
  characters: number
}

export function toUtcDay(now: Date): string {
  return now.toISOString().slice(0, 10)
}

export function voiceInputLanguageKeyPrefix(day: string): string {
  return `${VOICE_INPUT_LANGUAGE_KV_PREFIX}:${day}:`
}

/**
 * Keeps one transcribed phrase's language for the daily totals: a KV key
 * with a random name under the UTC day and the language, model, length and
 * characters as metadata, with no user id, request id, session, IP or user
 * agent. Nothing goes to Axiom per phrase: only the daily totals built by
 * `shipVoiceInputLanguageTotals` do, so a log line never points to one
 * dictation (owner decision of 2026-12-14, BES-23 D11; review B1). A failed
 * write loses one count and never fails the transcription.
 */
export function recordVoiceInputLanguage(
  stat: VoiceInputLanguageStat,
  waitUntil?: (promise: Promise<unknown>) => void,
  kv: Pick<KVNamespace, 'put'> = useKV(),
  now: Date = new Date(),
): void {
  const metadata: VoiceInputLanguageRecord = {
    l: stat.language ?? 'unknown',
    s: stat.languageSource,
    m: stat.model,
    p: stat.provider,
    t: Math.round(stat.seconds * 100) / 100,
    c: stat.characters,
  }
  const prefix = voiceInputLanguageKeyPrefix(toUtcDay(now))
  const key = `${prefix}${crypto.randomUUID()}`
  const promise = kv.put(key, '', {
    metadata,
    expirationTtl: VOICE_INPUT_LANGUAGE_TTL_SECONDS,
  }).catch(() => {
    return undefined
  })

  waitUntil?.(promise)
}

function isLanguageRecord(value: unknown): value is VoiceInputLanguageRecord {
  if (!value || typeof value !== 'object') {
    return false
  }

  const record = value as Record<string, unknown>

  return typeof record.l === 'string'
    && (record.s === 'auto' || record.s === 'hint')
    && typeof record.m === 'string'
    && typeof record.p === 'string'
    && typeof record.t === 'number'
    && typeof record.c === 'number'
}

/**
 * Sums one UTC day's phrase records by language, language source, model and
 * provider. Seconds are rounded to 2 decimals.
 */
export async function collectVoiceInputLanguageTotals(
  day: string,
  kv: Pick<KVNamespace, 'list'>,
): Promise<VoiceInputLanguageTotal[]> {
  const totals = new Map<string, VoiceInputLanguageTotal>()
  let cursor: string | undefined

  do {
    const page = await kv.list({
      prefix: voiceInputLanguageKeyPrefix(day),
      ...(cursor ? { cursor } : {}),
    })

    for (const key of page.keys) {
      if (!isLanguageRecord(key.metadata)) {
        continue
      }

      const record = key.metadata
      const group = [record.l, record.s, record.m, record.p].join('|')
      const total = totals.get(group) ?? {
        day,
        language: record.l,
        languageSource: record.s,
        model: record.m,
        provider: record.p,
        phrases: 0,
        seconds: 0,
        characters: 0,
      }

      total.phrases += 1
      total.seconds = Math.round((total.seconds + record.t) * 100) / 100
      total.characters += record.c
      totals.set(group, total)
    }

    cursor = page.list_complete ? undefined : page.cursor
  } while (cursor)

  return [...totals.values()]
}

function roundUpTo(value: number, step: number): number {
  return Math.ceil(value / step) * step
}

/**
 * Rounds a day's sums up before they leave KV (phrases to 5, seconds to
 * whole minutes, characters to 100), so a total cannot be matched to the
 * exact numbers of one person's request lines on a quiet day.
 */
export function roundVoiceInputLanguageTotal(
  total: VoiceInputLanguageTotal,
): VoiceInputLanguageTotal {
  return {
    ...total,
    phrases: roundUpTo(total.phrases, VOICE_INPUT_LANGUAGE_PHRASES_STEP),
    seconds: roundUpTo(total.seconds, VOICE_INPUT_LANGUAGE_SECONDS_STEP),
    characters: roundUpTo(
      total.characters,
      VOICE_INPUT_LANGUAGE_CHARACTERS_STEP,
    ),
  }
}

export function buildVoiceInputLanguageEvent(
  total: VoiceInputLanguageTotal,
): WideEvent {
  return {
    ...getEnvironment(),
    timestamp: `${total.day}T00:00:00.000Z`,
    level: 'info',
    service: 'app',
    action: VOICE_INPUT_LANGUAGE_ACTION,
    message: 'Voice input language daily total',
    attributes: {
      voiceInputLanguage: roundVoiceInputLanguageTotal(total),
    },
  } as WideEvent
}

export interface ShipVoiceInputLanguageTotalsResult {
  days: string[]
  events: number
}

/**
 * Ships the daily totals of every finished UTC day from the last
 * `VOICE_INPUT_LANGUAGE_DAYS_BACK` days that was not shipped yet, one Axiom
 * event per language, source, model and provider, then marks the day done.
 * The phrase keys are left to expire on their TTL (no per-key deletes, so a
 * busy day cannot exhaust the cron's subrequests). Runs hourly, so a day is
 * shipped shortly after it ends; KV list is eventually consistent, and a
 * write from the last minute of a day may miss its total.
 */
export async function shipVoiceInputLanguageTotals(input: {
  now: Date
  kv?: Pick<KVNamespace, 'list' | 'get' | 'put'>
  shipWideEvent?: typeof shipWideEventToAxiom
}): Promise<ShipVoiceInputLanguageTotalsResult> {
  const kv = input.kv ?? useKV()
  const shipWideEvent = input.shipWideEvent ?? shipWideEventToAxiom
  const result: ShipVoiceInputLanguageTotalsResult = { days: [], events: 0 }

  for (let back = VOICE_INPUT_LANGUAGE_DAYS_BACK; back >= 1; back--) {
    const day = toUtcDay(
      new Date(input.now.getTime() - back * MILLISECONDS_PER_DAY),
    )
    const doneKey = `${VOICE_INPUT_LANGUAGE_DONE_PREFIX}:${day}`

    if (await kv.get(doneKey)) {
      continue
    }

    const totals = await collectVoiceInputLanguageTotals(day, kv)

    for (const total of totals) {
      await shipWideEvent(buildVoiceInputLanguageEvent(total))
    }

    await kv.put(doneKey, '1', {
      expirationTtl: VOICE_INPUT_LANGUAGE_DONE_TTL_SECONDS,
    })
    result.days.push(day)
    result.events += totals.length
  }

  return result
}
