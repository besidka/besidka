import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { VoiceLocalTurn } from '~/utils/voice-chat/bridge'
import { createVoiceBridge } from '~/utils/voice-chat/bridge'

const LATE_WORDS_MS = 200

type RecordedEvent
  = [type: 'user' | 'voice', at: number, start: number, end: number, text: string]
    | [type: 'delegation', at: number, offset: number, id: string]

function readRecording(name: string): RecordedEvent[] {
  return JSON.parse(readFileSync(join(
    process.cwd(),
    `tests/fixtures/voice-chat/${name}.json`,
  ), 'utf-8'))
}

function replay(events: RecordedEvent[]) {
  const bridge = createVoiceBridge()
  const questions: string[] = []
  const localTurns: VoiceLocalTurn[] = []
  let waitingSince: number | null = null

  function settle(now: number): void {
    const isDue = waitingSince !== null
      && (bridge.isQuestionComplete() || now - waitingSince >= LATE_WORDS_MS)

    if (!isDue) {
      return
    }

    waitingSince = null
    questions.push(bridge.takeQuestion()?.text ?? '')
    localTurns.push(...bridge.takeLocalTurns())
  }

  for (const event of events) {
    settle(event[1])

    if (event[0] === 'delegation') {
      bridge.startDelegation(event[3], event[2])
      waitingSince = event[1]
    } else {
      const delta = { startMs: event[2], endMs: event[3], text: event[4] }

      if (event[0] === 'user') {
        bridge.addUserDelta(delta)
      } else {
        bridge.addVoiceDelta(delta)
      }
    }

    settle(event[1])
  }

  localTurns.push(...bridge.takeLocalTurns(true))

  return { questions, localTurns }
}

describe('voice bridge on recorded calls', () => {
  it('hears every question whole, also after an interruption', () => {
    const { questions, localTurns } = replay(readRecording('long-call'))

    expect(questions).toMatchInlineSnapshot(`
      [
        "Яка столиця Австралії і скільки людей там живе",
        "Порадь, будь ласка, що приготувати на вечерю з курки та рису",
        "Поясни простими словами, що таке інфляція",
        "Скільки буде сімнадцять помножити на двадцять три",
        "Які в мене завтра зустрічі в календарі",
        "Що нового сьогодні у світі технологій",
        "Склади короткий лист колезі, що я запізнюся на зустріч",
        "Чим Python відрізняється від JavaScript",
        "Хто написав повість «Тіні забутих предків»",
        "Порівняй, що краще для подорожі Карпатами: машина чи потяг",
        "Розкажи докладно, як виник Київ і чим він відомий",
        "Стоп, зачекай. Краще скажи, коли його заснували",
      ]
    `)
    expect(localTurns).toMatchInlineSnapshot(`
      [
        {
          "assistantText": "Привіт! У мене все гаразд, дякую. А в тебе як?",
          "userText": "Привіт! Як справи",
        },
        {
          "assistantText": "Будь ласка!",
          "userText": "Дякую, зрозуміло",
        },
        {
          "assistantText": "Так, добре чую.",
          "userText": "Ти мене добре чуєш",
        },
        {
          "assistantText": "Добре, зупиняюся.",
          "userText": "Ні-ні, досить, дякую",
        },
        {
          "assistantText": "До побачення!",
          "userText": "Добре, на все добре, до побачення",
        },
      ]
    `)
  })

  it('reads the short call', () => {
    expect(replay(readRecording('short-call'))).toMatchInlineSnapshot(`
      {
        "localTurns": [
          {
            "assistantText": "Привіт! У мене все добре, дякую. А в тебе?",
            "userText": "Привіт! Як справи",
          },
        ],
        "questions": [
          "Яка столиця Австралії й скільки людей там живе",
        ],
      }
    `)
  })
})
