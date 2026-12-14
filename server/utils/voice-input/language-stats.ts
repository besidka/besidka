import type { WideEvent } from 'evlog'
import { getEnvironment } from 'evlog'
import { shipWideEventToAxiom } from '~~/server/utils/evlog-drains'

export const VOICE_INPUT_LANGUAGE_ACTION = 'voice_input_language'

export interface VoiceInputLanguageStat {
  language: string | null
  languageSource: 'auto' | 'hint'
  model: string
  provider: string
  seconds: number
  characters: number
}

export function toHourTimestamp(now: Date): string {
  const hour = new Date(now)

  hour.setUTCMinutes(0, 0, 0)

  return hour.toISOString()
}

/**
 * The language statistic for one transcribed phrase, as its own Axiom event
 * that carries no user id, request id, session, IP or user agent, and a time
 * rounded down to the hour, so it cannot be joined back to the request line
 * or to a person (owner decision of 2026-12-14, BES-23 D11). The request
 * line itself never carries the language.
 */
export function buildVoiceInputLanguageEvent(
  stat: VoiceInputLanguageStat,
  now: Date = new Date(),
): WideEvent {
  return {
    ...getEnvironment(),
    timestamp: toHourTimestamp(now),
    level: 'info',
    service: 'app',
    action: VOICE_INPUT_LANGUAGE_ACTION,
    message: 'Voice input language',
    attributes: {
      voiceInputLanguage: {
        language: stat.language ?? 'unknown',
        languageSource: stat.languageSource,
        model: stat.model,
        provider: stat.provider,
        seconds: stat.seconds,
        characters: stat.characters,
      },
    },
  } as WideEvent
}

export function shipVoiceInputLanguageStat(
  stat: VoiceInputLanguageStat,
  waitUntil?: (promise: Promise<unknown>) => void,
): void {
  const promise = shipWideEventToAxiom(buildVoiceInputLanguageEvent(stat))
    .catch(() => {
      return undefined
    })

  waitUntil?.(promise)
}
