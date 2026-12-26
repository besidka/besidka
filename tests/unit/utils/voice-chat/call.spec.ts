import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { VoiceReplyProgress } from '~/types/voice-call'
import type { VoiceTransport } from '~/utils/voice-chat/transport'
import { createVoiceCall } from '~/utils/voice-chat/call'

type RecordedEvent
  = [type: 'user' | 'voice', at: number, start: number, end: number, text: string]
    | [type: 'delegation', at: number, offset: number, id: string]

function setup(
  ask: (question: string) => unknown = () => {},
  save: () => unknown = () => {},
) {
  const log: string[] = []
  const fillers: [id: string, instruction: string][] = []
  const reply: { progress: VoiceReplyProgress | null } = { progress: null }
  const transport: VoiceTransport = {
    connect: async () => {},
    speak: (id, text) => log.push(`speak ${id}: ${text}`),
    announce: (id, text) => log.push(`speak ${id}: ${text}`),
    fill: (id, text) => fillers.push([id, text]),
    dropSpeech: () => log.push('drop'),
    inform: (id, text) => log.push(`inform ${id}: ${text}`),
    setMuted: () => {},
    close: vi.fn(async () => {}),
  }
  const states: string[] = []
  const onEnd = vi.fn()
  const call = createVoiceCall({
    limits: { maxCallSeconds: 1_800, maxStandbySeconds: 300 },
    ask: async (question) => {
      log.push(`ask: ${question}`)
      await ask(question)
    },
    stopReply: async () => {
      log.push('stop')
    },
    saveTurns: async (turns) => {
      log.push(`save: ${turns.map(turn => turn.userText).join(' | ')}`)
      await save()
    },
    readProgress: () => reply.progress,
    playHeardSound: () => log.push('sound'),
    onState: state => states.push(state),
    onUsage: () => {},
    onEnd,
  })
  let clock = 0

  call.attach(transport)
  call.onTransportEvent({ type: 'ready' })

  function say(type: 'user-text' | 'voice-text', text: string): void {
    clock += 1_000
    call.onTransportEvent({
      type,
      delta: { text, startMs: clock, endMs: clock + 200 },
    })
  }

  return {
    call,
    transport,
    log,
    fillers,
    reply,
    states,
    onEnd,
    user: (text: string) => say('user-text', text),
    voice: (text: string) => say('voice-text', text),
    signal(id: string, offsetMs: number = clock) {
      call.onTransportEvent({ type: 'question', id, offsetMs })
    },
    now: () => clock,
  }
}

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('voice call', () => {
  it('asks the chat model and speaks its reply by sentences', async () => {
    const { call, user, signal, log, states } = setup()

    user('What is the capital of Australia')
    signal('q1')
    await vi.advanceTimersByTimeAsync(0)
    call.updateReply('The capital is Canberra, a planned city. It has')
    call.updateReply('The capital is Canberra, a planned city. It has parks.')
    call.finishReply()

    expect(log).toEqual([
      'sound',
      'ask: What is the capital of Australia',
      'speak q1: The capital is Canberra, a planned city.',
      'speak q1: It has parks.',
    ])
    expect(states).toEqual(['listening', 'thinking'])
  })

  it('waits for the last words before it asks', async () => {
    const { user, signal, log, now } = setup()

    user('What is the capital')
    signal('q1', now() + 1_500)
    await vi.advanceTimersByTimeAsync(100)

    expect(log).toEqual(['sound'])

    user(' of Australia')
    await vi.advanceTimersByTimeAsync(250)
    user(' now')
    await vi.advanceTimersByTimeAsync(250)

    expect(log).toEqual(['sound', 'ask: What is the capital of Australia'])
  })

  it('saves small talk before the next question', async () => {
    const { user, voice, signal, log } = setup()

    user('Hello')
    voice('Hi there!')
    user('What time is it')
    signal('q1')
    await vi.advanceTimersByTimeAsync(0)

    expect(log).toEqual(['sound', 'save: Hello', 'ask: What time is it'])
  })

  it('replaces a running answer with the new question', async () => {
    const { call, user, signal, log } = setup()

    user('Tell me about Kyiv')
    signal('q1')
    await vi.advanceTimersByTimeAsync(0)
    call.updateReply('Kyiv is a very old city on the Dnipro. Its')
    user('Stop, when was it founded')
    signal('q2')
    call.updateReply('Kyiv is a very old city on the Dnipro. Its history is long and full of wars. ')
    await vi.advanceTimersByTimeAsync(0)
    call.updateReply('It was founded in the fifth century.')
    call.finishReply()

    expect(log).toEqual([
      'sound',
      'ask: Tell me about Kyiv',
      'speak q1: Kyiv is a very old city on the Dnipro.',
      'sound',
      'stop',
      'ask: Stop, when was it founded',
      'speak q2: It was founded in the fifth century.',
    ])
  })

  it('does not speak on after the user asked to stop', async () => {
    const { call, user, voice, signal, log } = setup()

    user('Tell me about Kyiv')
    signal('q1')
    await vi.advanceTimersByTimeAsync(0)
    call.updateReply('Kyiv is a very old city on the Dnipro. It')
    voice('Kyiv is a very')
    user('no thanks, enough')
    voice('All right.')
    call.updateReply('Kyiv is a very old city on the Dnipro. It has parks.')
    call.finishReply()

    expect(log.at(-1)).toBe('inform q1: It has parks.')
  })

  it('speaks an answer although the user spoke while waiting for it',
    async () => {
      const { call, user, voice, signal, log } = setup()

      user('What is the capital of Australia')
      signal('q1')
      await vi.advanceTimersByTimeAsync(0)
      user('if you know it')
      voice('One moment.')
      user('Thanks a lot')
      voice('You are welcome!')
      call.updateReply('The capital is Canberra, a planned city.')
      call.finishReply()

      expect(log.at(-1))
        .toBe('speak q1: The capital is Canberra, a planned city.')
    },
  )

  it('speaks an answer although the user spoke before it was heard',
    async () => {
      const { call, user, voice, signal, log } = setup()

      user('What is the capital of Australia')
      signal('q1')
      await vi.advanceTimersByTimeAsync(0)
      call.updateReply('The capital is Canberra. It')
      user('Do you still hear me')
      voice('The capital is Canberra.')
      call.updateReply('The capital is Canberra. It was planned.')
      call.finishReply()

      expect(log.at(-1)).toBe('speak q1: It was planned.')
    },
  )

  it('saves small talk in the silence after it, once', async () => {
    const { user, voice, signal, log } = setup()

    user('Hi, how are you?')
    voice('Good, and you?')
    await vi.advanceTimersByTimeAsync(3_000)

    expect(log).toEqual([])

    await vi.advanceTimersByTimeAsync(300)

    expect(log).toEqual(['save: Hi, how are you?'])

    user('What is new?')
    signal('q1')
    await vi.advanceTimersByTimeAsync(0)

    expect(log.slice(1)).toEqual(['sound', 'ask: What is new?'])
  })

  it('asks only after a save that is still running', async () => {
    let finishSave = () => {}
    const { user, voice, signal, log } = setup(() => {}, () => {
      return new Promise<void>((resolve) => {
        finishSave = resolve
      })
    })

    user('Hi, how are you?')
    voice('Good, and you?')
    await vi.advanceTimersByTimeAsync(3_300)
    user('What is new?')
    signal('q1')
    await vi.advanceTimersByTimeAsync(0)

    expect(log).toEqual(['save: Hi, how are you?', 'sound'])

    finishSave()
    await vi.advanceTimersByTimeAsync(0)

    expect(log.at(-1)).toBe('ask: What is new?')
  })

  it('never saves a spoken answer as small talk', async () => {
    const { call, user, voice, signal, log } = setup()

    user('Tell me about Kyiv')
    signal('q1')
    await vi.advanceTimersByTimeAsync(0)
    call.updateReply('Kyiv is a very old city on the Dnipro.')
    call.finishReply()
    await vi.advanceTimersByTimeAsync(3_000)
    voice('Kyiv is a very old city')
    user('uh-huh')
    voice(' on the Dnipro.')
    await vi.advanceTimersByTimeAsync(5_000)
    user('Thanks')
    voice('You are welcome!')
    user('And Lviv?')
    signal('q2')
    await vi.advanceTimersByTimeAsync(0)

    expect(log.slice(-3)).toEqual(['sound', 'save: Thanks', 'ask: And Lviv?'])
  })

  it('answers a correction after a second signal without words', async () => {
    let release = () => {}
    const { call, user, signal, log } = setup((question) => {
      return question.includes('Australia')
        ? undefined
        : new Promise<void>((resolve) => {
          release = resolve
        })
    })

    user('The capital of Austria')
    signal('q1')
    await vi.advanceTimersByTimeAsync(0)
    user('no, of Australia')
    signal('q2')
    signal('q3')
    await vi.advanceTimersByTimeAsync(300)
    release()
    await vi.advanceTimersByTimeAsync(0)
    call.updateReply('The capital is Canberra, a planned city.')
    call.finishReply()

    expect(log.slice(-3)).toEqual([
      'stop',
      'ask: no, of Australia',
      'speak q3: The capital is Canberra, a planned city.',
    ])
  })

  it.each([
    ['words right after the signal', ['if you know it'], 0],
    ['two listening words', ['oh, okay'], 0],
    ['one word after a pause of the voice', ['yes'], 2_000],
  ])('never saves the answer after %s', async (_case, words, pauseMs) => {
    const { call, user, voice, signal, log } = setup()

    user('Tell me about Kyiv')
    signal('q1')
    await vi.advanceTimersByTimeAsync(0)
    call.updateReply('Kyiv is a very old city. It lies on the Dnipro river.')
    call.finishReply()
    voice('Kyiv is a very old city.')
    await vi.advanceTimersByTimeAsync(pauseMs)
    words.forEach(user)
    voice(' It lies on the')
    voice(' Dnipro river.')
    await vi.advanceTimersByTimeAsync(3_000)
    user('Thank you, bye')
    voice('You are welcome, talk to you soon!')
    await call.end('hangup')

    expect(log.filter(line => line.startsWith('save')))
      .toEqual(['save: Thank you, bye'])
  })

  it('asks although the small talk was refused, and saves it later',
    async () => {
      const refused = vi.fn().mockRejectedValueOnce(new Error('409'))
      const { user, voice, signal, log } = setup(undefined, refused)

      user('Hello')
      voice('Hi there!')
      user('What time is it')
      signal('q1')
      await vi.advanceTimersByTimeAsync(0)

      expect(log.at(-1)).toBe('ask: What time is it')

      user('And in Lviv')
      signal('q2')
      await vi.advanceTimersByTimeAsync(0)

      expect(log.filter(line => line.startsWith('save')))
        .toEqual(['save: Hello', 'save: Hello'])
    },
  )

  it('ignores the late end of a reply that a new question stopped',
    async () => {
      let release = () => {}
      const { call, user, signal, log } = setup((question) => {
        return question.includes('Lviv')
          ? new Promise<void>((resolve) => {
            release = resolve
          })
          : undefined
      })

      user('Tell me about Kyiv')
      signal('q1')
      await vi.advanceTimersByTimeAsync(0)
      user('no, about Lviv')
      signal('q2')
      await vi.advanceTimersByTimeAsync(0)
      call.finishReply()
      call.failReply()
      call.requestApproval()
      release()
      await vi.advanceTimersByTimeAsync(0)
      call.updateReply('Lviv is a city in the west of Ukraine.')
      call.finishReply()

      expect(log.slice(-2)).toEqual([
        'ask: no, about Lviv',
        'speak q2: Lviv is a city in the west of Ukraine.',
      ])
    },
  )

  it('asks nothing after the user hung up', async () => {
    const { call, transport, user, signal, log } = setup()

    vi.mocked(transport.close).mockImplementation(async () => {
      await new Promise(resolve => setTimeout(resolve, 3_000))
    })
    call.end('hangup')
    user('Send the letter')
    signal('q1')
    await vi.advanceTimersByTimeAsync(4_000)

    expect(log).toEqual([])
  })

  it('takes single words during an answer for listening signals', async () => {
    const { call, user, signal, log } = setup()

    user('Tell me about Kyiv')
    signal('q1')
    await vi.advanceTimersByTimeAsync(0)
    user('yes')
    user('okay')
    call.updateReply('Kyiv is a very old city on the Dnipro.')
    call.finishReply()

    expect(log.at(-1)).toBe('speak q1: Kyiv is a very old city on the Dnipro.')
  })

  it('sends a question together with a quick correction', async () => {
    let release = () => {}
    const { user, signal, log } = setup(() => {
      return new Promise<void>((resolve) => {
        release = resolve
      })
    })

    user('First question')
    signal('q1')
    await vi.advanceTimersByTimeAsync(0)
    user('The capital of Austria')
    signal('q2')
    user('no, of Australia')
    signal('q3')
    release()
    await vi.advanceTimersByTimeAsync(0)

    expect(log.filter(line => line.startsWith('ask'))).toEqual([
      'ask: First question',
      'ask: The capital of Austria no, of Australia',
    ])
  })

  it('stops reading a very long answer and names the screen', async () => {
    const { call, user, signal, log } = setup()

    user('Tell me everything')
    signal('q1')
    await vi.advanceTimersByTimeAsync(0)
    call.updateReply('This is one sentence of a long answer. '.repeat(100))
    call.finishReply()

    const spoken = log.filter(line => line.startsWith('speak'))

    expect(spoken.join('').length).toBeLessThan(2_200)
    expect(spoken.at(-1)).toContain('rest of the answer is on the screen')
  })

  it('skips what it has spoken when a reply is recovered', async () => {
    const { call, user, signal, log } = setup()

    user('Tell me about Kyiv')
    signal('q1')
    await vi.advanceTimersByTimeAsync(0)
    call.updateReply('Kyiv is a very old city on the Dnipro. ')
    call.updateReply('')
    call.updateReply('Kyiv is a very')
    call.updateReply('Kyiv is a very old city on the Dnipro. It is big.')
    call.finishReply()

    expect(log.filter(line => line.startsWith('speak'))).toEqual([
      'speak q1: Kyiv is a very old city on the Dnipro.',
      'speak q1: It is big.',
    ])
  })

  it('names an approval once and speaks on after it', async () => {
    const { call, user, signal, log } = setup()

    user('Send the letter')
    signal('q1')
    await vi.advanceTimersByTimeAsync(0)
    call.requestApproval()
    call.requestApproval()
    call.updateReply('I have sent the letter to your colleague.')
    call.finishReply()

    expect(log.slice(2)).toEqual([
      expect.stringContaining('permission waits on the screen'),
      'speak q1: I have sent the letter to your colleague.',
    ])
  })

  it('tells the voice where the reply is', async () => {
    const { call, transport, user, signal } = setup()
    const setReplyState = vi.fn()

    Object.assign(transport, { setReplyState })
    user('Send the letter')
    signal('q1')
    await vi.advanceTimersByTimeAsync(0)
    call.resumeReply()
    call.requestApproval()
    call.resumeReply()
    call.resumeReply()
    call.finishReply()

    expect(setReplyState.mock.calls.flat())
      .toEqual(['approval', 'running', 'done'])
  })

  it('says so when the chat model fails or writes no text', async () => {
    const { call, user, signal, log } = setup((question) => {
      if (question === 'Broken') {
        throw new Error('offline')
      }
    })

    user('Broken')
    signal('q1')
    await vi.advanceTimersByTimeAsync(0)

    expect(log.at(-1)).toContain('could not answer')

    user('Draw a cat')
    signal('q2')
    await vi.advanceTimersByTimeAsync(0)
    call.finishReply()

    expect(log.at(-1)).toContain('finished without a text')
  })

  describe('while the user waits', () => {
    async function asked() {
      const started = setup()

      started.user('What is new in the world')
      started.signal('q1')
      await vi.advanceTimersByTimeAsync(0)

      return started
    }

    it('says at once that it is on it, and never twice', async () => {
      const { fillers, log } = await asked()

      await vi.advanceTimersByTimeAsync(1_000)
      expect(fillers).toEqual([])

      await vi.advanceTimersByTimeAsync(500)
      expect(fillers).toEqual([['q1', expect.stringContaining('on it')]])

      await vi.advanceTimersByTimeAsync(4_000)
      expect(fillers).toHaveLength(1)
      expect(log).toHaveLength(2)
    })

    it('counts a lead-in from before the question came', async () => {
      const { fillers, user, voice, signal } = setup()

      user('What is new in the world')
      await vi.advanceTimersByTimeAsync(100)
      voice('Let me check.')
      await vi.advanceTimersByTimeAsync(200)
      signal('q1')
      await vi.advanceTimersByTimeAsync(4_000)

      expect(fillers).toEqual([])

      await vi.advanceTimersByTimeAsync(6_000)

      expect(fillers).toEqual([['q1', expect.stringContaining('progress')]])
    })

    it('leaves out the lead-in when the voice said one itself', async () => {
      const { fillers, voice } = await asked()

      voice('Let me check.')
      await vi.advanceTimersByTimeAsync(5_000)

      expect(fillers).toEqual([])
    })

    it('tells the news every few seconds, with the numbers', async () => {
      const { fillers, voice, reply } = await asked()

      voice('Let me check.')
      reply.progress = {
        step: 'searching the web',
        facts: ['web pages found: 8'],
      }
      await vi.advanceTimersByTimeAsync(6_500)

      expect(fillers).toHaveLength(1)
      expect(fillers[0]![1])
        .toContain('searching the web. So far: web pages found: 8.')

      voice('I have found eight pages.')
      await vi.advanceTimersByTimeAsync(6_500)
      expect(fillers).toHaveLength(1)

      await vi.advanceTimersByTimeAsync(3_000)
      expect(fillers).toHaveLength(2)

      reply.progress = {
        step: 'searching the web',
        facts: ['web pages found: 20'],
      }
      await vi.advanceTimersByTimeAsync(5_250)
      expect(fillers).toHaveLength(3)
      expect(fillers[2]![1]).toContain('web pages found: 20')
    })

    it('asks for no number when there is nothing to count', async () => {
      const { fillers, reply } = await asked()

      await vi.advanceTimersByTimeAsync(9_500)

      expect(fillers.at(-1)![1]).toContain('has waited 9 seconds')
      expect(fillers.at(-1)![1]).toContain('without any number')

      reply.progress = {
        step: 'searching the web',
        facts: ['web pages found: 8'],
      }
      await vi.advanceTimersByTimeAsync(9_500)

      expect(fillers.at(-1)![1]).not.toContain('without any number')
    })

    it('speaks half as often in a very long wait', async () => {
      const { fillers } = await asked()

      await vi.advanceTimersByTimeAsync(120_000)

      const count = fillers.length

      await vi.advanceTimersByTimeAsync(60_000)

      expect(count).toBeGreaterThan(12)
      expect(fillers.length - count).toBeLessThan(5)
    })

    it('stays silent while the user speaks', async () => {
      const { fillers, user } = await asked()

      await vi.advanceTimersByTimeAsync(1_000)
      user('and also')
      await vi.advanceTimersByTimeAsync(1_500)

      expect(fillers).toEqual([])
    })

    it('stops with the answer, also when a part of it was spoken',
      async () => {
        const { call, fillers, voice, reply } = await asked()

        call.updateReply('Here is the first part of it. And')
        voice('Here is the first part of it.')
        reply.progress = { step: 'making an image', facts: [] }
        await vi.advanceTimersByTimeAsync(7_000)
        expect(fillers).toHaveLength(1)

        call.updateReply('Here is the first part of it. And the rest.')
        call.finishReply()
        await vi.advanceTimersByTimeAsync(60_000)
        expect(fillers).toHaveLength(1)
      },
    )

    it('says nothing while a permission waits, and goes on after it',
      async () => {
        const { call, fillers } = await asked()

        call.requestApproval()
        await vi.advanceTimersByTimeAsync(60_000)
        expect(fillers).toEqual([])

        call.resumeReply()
        await vi.advanceTimersByTimeAsync(1_000)
        expect(fillers).toHaveLength(1)
      },
    )

    it('says nothing after the user stopped it or hung up', async () => {
      const stopped = await asked()

      stopped.call.dropReply()
      await vi.advanceTimersByTimeAsync(60_000)
      expect(stopped.fillers).toEqual([])

      const ended = await asked()

      await ended.call.end('hangup')
      await vi.advanceTimersByTimeAsync(60_000)
      expect(ended.fillers).toEqual([])
    })

    it('says nothing about the rest of an answer for the screen',
      async () => {
        const { call, fillers } = await asked()

        call.updateReply('This is one sentence of a long answer. '.repeat(50))
        await vi.advanceTimersByTimeAsync(60_000)

        expect(fillers).toEqual([])
      },
    )

    it('keeps the answer when the user speaks into a filler', async () => {
      const { call, user, voice, log } = await asked()

      await vi.advanceTimersByTimeAsync(1_500)
      voice('One second, ')
      call.updateReply('The capital of Australia is Canberra. ')
      voice('let me look that up.')
      user('Thanks, I am waiting')
      voice('Of course.')
      user('Take your time')

      expect(log).not.toContain('drop')

      voice('The capital of Australia is Canberra.')
      user('Stop, that is enough')
      expect(log).toContain('drop')
    })

    it('keeps it also when a first sentence was heard before', async () => {
      const { call, user, voice, log } = await asked()

      call.updateReply('I will search the web for that.\n\n')
      voice('I will search the web for that.')
      await vi.advanceTimersByTimeAsync(9_000)
      voice('I have found eight pages.')
      user('Thanks, I am waiting')
      call.updateReply(
        'I will search the web for that.\n\nThe answer is forty two.\n',
      )

      expect(log).not.toContain('drop')
      expect(log).toContain('speak q1: The answer is forty two.')
    })

    it('keeps it when the user speaks in the silence after a sentence',
      async () => {
        const { call, log } = await asked()
        const hear = (
          type: 'user-text' | 'voice-text',
          text: string,
          startMs: number,
        ) => {
          call.onTransportEvent({
            type,
            delta: { text, startMs, endMs: startMs + 1_000 },
          })
        }

        call.updateReply('I will search the web for that.\n\n')
        hear('voice-text', 'I will search the web for that.', 3_000)
        hear('user-text', 'Okay, ', 7_000)
        hear('user-text', 'I am waiting', 8_000)
        expect(log).not.toContain('drop')

        call.updateReply(
          'I will search the web for that.\n\nThe answer is forty two.\n',
        )
        hear('voice-text', 'The answer is forty two.', 12_000)
        hear('user-text', 'Stop, ', 14_500)
        hear('user-text', 'that is enough', 15_600)
        expect(log).toContain('drop')
      },
    )

    it('takes the word of the transport for what is spoken', async () => {
      const { call, user, log } = await asked()
      const hear = (kind: 'filler' | 'talk' | 'answer') => {
        call.onTransportEvent({
          type: 'voice-text',
          kind,
          delta: { text: 'The answer is forty two.', startMs: 9_000, endMs: 9_900 },
        })
      }

      call.updateReply('The answer is forty two.\n')
      hear('filler')
      user('Thanks, I am waiting')
      hear('talk')
      user('Take your time')
      expect(log).not.toContain('drop')

      hear('answer')
      user('Stop, that is enough')
      expect(log).toContain('drop')
    })

    it('does not save what it says as small talk', async () => {
      const { call, user, voice, log } = await asked()

      user('Thanks a lot')
      voice('You are welcome!')
      await vi.advanceTimersByTimeAsync(9_500)
      voice('I have found eight pages.')
      call.updateReply('Nothing new.')
      call.finishReply()
      voice('Nothing new.')
      await vi.advanceTimersByTimeAsync(2_000)
      await call.end('hangup')

      expect(log.filter(line => line.startsWith('save')))
        .toEqual(['save: Thanks a lot'])
    })
  })

  it('ends after the standby limit and the call limit', async () => {
    const idle = setup()

    idle.call.onTransportEvent({ type: 'standby' })
    await vi.advanceTimersByTimeAsync(200_000)
    idle.call.onTransportEvent({ type: 'active' })
    await vi.advanceTimersByTimeAsync(200_000)

    expect(idle.onEnd).not.toHaveBeenCalled()

    idle.call.onTransportEvent({ type: 'standby' })
    await vi.advanceTimersByTimeAsync(300_000)

    expect(idle.onEnd).toHaveBeenCalledExactlyOnceWith('idle')

    const long = setup()

    await vi.advanceTimersByTimeAsync(1_800_000)

    expect(long.onEnd).toHaveBeenCalledExactlyOnceWith('limit')
    expect(long.transport.close).toHaveBeenCalledOnce()
  })

  it('saves the last small talk and ends once', async () => {
    const { call, user, voice, log, onEnd } = setup()

    user('Goodbye')
    voice('Bye!')
    call.onTransportEvent({ type: 'closed', isLost: true })
    await call.end('hangup')

    expect(log).toEqual(['save: Goodbye'])
    expect(onEnd).toHaveBeenCalledExactlyOnceWith('connection-lost')
  })

  it('replays a recorded call of four minutes', async () => {
    const { call, log } = setup()
    const events: RecordedEvent[] = JSON.parse(readFileSync(join(
      process.cwd(),
      'tests/fixtures/voice-chat/long-call.json',
    ), 'utf-8'))
    let clock = 0

    for (const event of events) {
      await vi.advanceTimersByTimeAsync(event[1] - clock)
      clock = event[1]

      if (event[0] === 'delegation') {
        call.onTransportEvent({
          type: 'question', id: event[3], offsetMs: event[2],
        })
      } else {
        call.onTransportEvent({
          type: event[0] === 'user' ? 'user-text' : 'voice-text',
          delta: { startMs: event[2], endMs: event[3], text: event[4] },
        })
      }
    }

    await call.end('hangup')

    expect(log.filter(line => /^(ask|save)/.test(line)))
      .toMatchInlineSnapshot(`
        [
          "save: Привіт! Як справи",
          "ask: Яка столиця Австралії і скільки людей там живе",
          "ask: Порадь, будь ласка, що приготувати на вечерю з курки та рису",
          "save: Дякую, зрозуміло",
          "ask: Поясни простими словами, що таке інфляція",
          "ask: Скільки буде сімнадцять помножити на двадцять три",
          "save: Ти мене добре чуєш",
          "ask: Які в мене завтра зустрічі в календарі",
          "ask: Що нового сьогодні у світі технологій",
          "ask: Склади короткий лист колезі, що я запізнюся на зустріч",
          "ask: Чим Python відрізняється від JavaScript",
          "ask: Хто написав повість «Тіні забутих предків»",
          "ask: Порівняй, що краще для подорожі Карпатами: машина чи потяг",
          "ask: Розкажи докладно, як виник Київ і чим він відомий",
          "ask: Стоп, зачекай. Краще скажи, коли його заснували",
          "save: Ні-ні, досить, дякую | Добре, на все добре, до побачення",
        ]
      `)
  })
})
