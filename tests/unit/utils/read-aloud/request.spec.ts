import { parseError } from 'evlog'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchReadAloudSpeech } from '~/utils/read-aloud/request'

const REQUEST = {
  chatSlug: '01JFXA0000000000000000000A',
  messageId: 'message-1',
  piece: 0,
  model: 'grok-tts',
}

function send() {
  return fetchReadAloudSpeech(REQUEST, new AbortController().signal)
}

beforeEach(() => {
  vi.stubGlobal('URL', Object.assign(URL, {
    createObjectURL: () => 'blob:sound',
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fetchReadAloudSpeech', () => {
  it('returns the sound with its headers', async () => {
    const usage = { model: 'grok-tts', cost: 0.01 }

    vi.stubGlobal('fetch', vi.fn(async () => new Response('sound', {
      headers: {
        'X-Read-Aloud-Pieces': '4',
        'X-Read-Aloud-Usage': JSON.stringify(usage),
      },
    })))

    expect(await send()).toEqual({ url: 'blob:sound', pieces: 4, usage })
  })

  it('works without the headers', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('sound')))

    expect(await send()).toMatchObject({ pieces: 1, usage: null })
  })

  it('throws an error that keeps the reason of the server', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      statusCode: 422,
      message: 'xAI refused your key',
      data: { code: 'read-aloud-key-refused', fix: 'Check your key.' },
    }, { status: 422 })))

    const failure = await send().catch(exception => exception)

    expect(parseError(failure)).toMatchObject({
      message: 'xAI refused your key',
      code: 'read-aloud-key-refused',
      fix: 'Check your key.',
    })
  })
})
