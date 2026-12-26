import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { speakWithOpenAi } from '~~/server/utils/read-aloud/openai-speech'

class FakeSocket extends EventTarget {
  sent: Record<string, any>[] = []
  accept = vi.fn()
  close = vi.fn()

  constructor(private answer: (socket: FakeSocket) => void) {
    super()
  }

  send(message: string) {
    this.sent.push(JSON.parse(message))

    if (this.sent.at(-1)!.type === 'response.create') {
      queueMicrotask(() => this.answer(this))
    }
  }

  receive(event: unknown) {
    this.dispatchEvent(new MessageEvent('message', {
      data: typeof event === 'string' ? event : JSON.stringify(event),
    }))
  }
}

let socket: FakeSocket
const fetchMock = vi.fn()

function connect(answer: (socket: FakeSocket) => void) {
  socket = new FakeSocket(answer)
  fetchMock.mockResolvedValue({ webSocket: socket })
}

function speak(abortSignal = new AbortController().signal) {
  return speakWithOpenAi({
    apiKey: 'user-key',
    modelId: 'gpt-realtime-2.1-mini',
    voice: 'marin',
    text: 'Read me',
    abortSignal,
  })
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('speakWithOpenAi', () => {
  it('reads the text over one session and closes it', async () => {
    connect((open) => {
      open.receive('not json')
      open.receive({ type: 'response.output_audio.delta', delta: btoa('ab') })
      open.receive({ type: 'response.output_audio.delta', delta: btoa('cd') })
      open.receive({ type: 'response.done', response: { status: 'completed' } })
    })

    const wav = await speak()

    expect(new TextDecoder().decode(wav.subarray(44))).toBe('abcd')
    expect(fetchMock.mock.calls[0]![1].headers.Authorization)
      .toBe('Bearer user-key')
    expect(socket.sent[0]!.session).toMatchObject({
      output_modalities: ['audio'],
      audio: { output: { voice: 'marin' } },
    })
    expect(socket.sent[1]!.response.input[0].content[0].text)
      .toBe('<text>Read me</text>')
    expect(socket.close).toHaveBeenCalledOnce()
  })

  it('keeps the reason of a refused key', async () => {
    fetchMock.mockResolvedValue(Response.json(
      { error: { code: 'invalid_api_key' } },
      { status: 401 },
    ))

    await expect(speak()).rejects.toMatchObject({
      statusCode: 401,
      data: { error: { code: 'invalid_api_key' } },
    })
  })

  it('fails when the response fails', async () => {
    connect(open => open.receive({
      type: 'response.done',
      response: {
        status: 'failed',
        status_details: { error: { code: 'insufficient_quota' } },
      },
    }))

    await expect(speak()).rejects.toMatchObject({
      data: { error: { code: 'insufficient_quota' } },
    })
    expect(socket.close).toHaveBeenCalledOnce()
  })

  it('fails on an error event and on a closed socket', async () => {
    connect(open => open.receive({
      type: 'error',
      error: { type: 'invalid_request_error', code: 'rate_limit_exceeded' },
    }))
    await expect(speak()).rejects.toMatchObject({ statusCode: 429 })

    connect(open => open.dispatchEvent(new Event('close')))
    await expect(speak()).rejects.toMatchObject({ statusCode: 502 })
  })

  it('stops at the time limit', async () => {
    const abort = new AbortController()

    connect(() => abort.abort(new DOMException('late', 'TimeoutError')))

    await expect(speak(abort.signal)).rejects
      .toMatchObject({ name: 'TimeoutError' })
    expect(socket.close).toHaveBeenCalledOnce()
  })
})
