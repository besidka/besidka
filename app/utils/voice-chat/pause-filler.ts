import type { VoiceReplyProgress } from '~/types/voice-call'

const CHECK_INTERVAL_MS = 250

/** GPT-Live says "let me check" by itself about 0.8 s after its signal. */
const LEAD_IN_AFTER_MS = 1_200

/** Gemini often says "let me check" before it passes the question on. */
const OWN_LEAD_IN_MS = 1_500

/** Silence before the voice tells about a new step or a new number. */
const NEWS_AFTER_MS = 5_000

/** Silence before the voice says only that the work goes on. */
const NO_NEWS_AFTER_MS = 8_000

/** After this long the voice speaks half as often. */
const LONG_WAIT_MS = 120_000

/** The user may still go on with the sentence. */
const USER_QUIET_MS = 2_000

const COMMON_RULES = 'Say it in the language of the user, as a person who is '
  + 'doing the work would, in the first person. Do not answer any part of '
  + 'the question, name no fact of the answer even when you know it, and ask '
  + 'nothing. Say nothing that this note does not say, such as how long it '
  + 'will take. Then wait in silence.'

const LEAD_IN = 'This is not the answer yet. Say one very short, natural '
  + 'sentence that you are on it, such as "One second, let me look that up", '
  + 'in words that fit the question. Never say that the answer is here. '
  + COMMON_RULES

function describeUpdate(input: {
  progress: VoiceReplyProgress | null
  waitedMs: number
}): string {
  const { step, facts } = input.progress ?? { step: 'thinking', facts: [] }
  const done = facts.length
    ? `So far: ${facts.join('; ')}.`
    : `The user has waited ${Math.round(input.waitedMs / 1_000)} seconds, `
      + 'and there is nothing to count yet.'
  const detail = facts.length
    ? 'with the most interesting of these numbers'
    : 'without any number or detail of the work'

  return 'This is not the answer yet, only the progress of the work. Now: '
    + `${step}. ${done} Tell the user about it in one short, natural `
    + `sentence ${detail}, and in other words than the last time. `
    + COMMON_RULES
}

function describeKey(progress: VoiceReplyProgress | null): string {
  return progress ? [progress.step, ...progress.facts].join('; ') : ''
}

/**
 * Decides when the voice says something while the user waits for the chat
 * model (BES-722): a short lead-in at once, then the progress every few
 * seconds. A pause is only what the user hears as one, so it counts from the
 * last word of the voice.
 */
export function createPauseFiller(input: {
  /** An answer is due and nothing forbids to speak now. */
  isWaiting: () => boolean
  isVoiceActive: () => boolean
  /** Reads the whole reply, so it runs only when it is time to speak. */
  readProgress: () => VoiceReplyProgress | null
  say: (instruction: string) => void
}) {
  let timer: ReturnType<typeof setInterval> | undefined
  let startedAt = 0
  let quietSince = 0
  let userSpokeAt = 0
  let voiceSpokeAt = 0
  let hasSpoken = false
  let toldKey = ''

  function say(instruction: string): void {
    hasSpoken = true
    quietSince = Date.now()
    input.say(instruction)
  }

  function check(): void {
    const now = Date.now()

    if (input.isVoiceActive()) {
      quietSince = now

      return
    }

    if (!input.isWaiting() || now - userSpokeAt < USER_QUIET_MS) {
      return
    }

    if (!hasSpoken) {
      if (now - startedAt >= LEAD_IN_AFTER_MS) {
        say(LEAD_IN)
      }

      return
    }

    const waitedMs = now - startedAt
    const quietMs = (now - quietSince) / (waitedMs > LONG_WAIT_MS ? 2 : 1)

    if (quietMs < NEWS_AFTER_MS) {
      return
    }

    const progress = input.readProgress()
    const key = describeKey(progress)

    if (key === toldKey && quietMs < NO_NEWS_AFTER_MS) {
      return
    }

    toldKey = key
    say(describeUpdate({ progress, waitedMs }))
  }

  return {
    /** The user has asked something. */
    start(): void {
      clearInterval(timer)
      startedAt = Date.now()
      quietSince = startedAt
      hasSpoken = voiceSpokeAt > userSpokeAt
        && startedAt - voiceSpokeAt < OWN_LEAD_IN_MS
      userSpokeAt = 0
      toldKey = ''
      timer = setInterval(check, CHECK_INTERVAL_MS)
    },
    stop(): void {
      clearInterval(timer)
    },
    /** The voice speaks, or it has just got something to say. */
    onVoice(): void {
      hasSpoken = true
      voiceSpokeAt = Date.now()
      quietSince = voiceSpokeAt
    },
    onUserWords(): void {
      userSpokeAt = Date.now()
    },
  }
}
