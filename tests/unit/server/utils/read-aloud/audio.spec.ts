import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  downloadSpeech,
  measureSpeechSeconds,
  postForAudio,
  toSpeechAudio,
  wrapPcmAsWav,
} from '~~/server/utils/read-aloud/audio'

const URL_NAME = 'https://provider.test/speech'
const signal = new AbortController().signal

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('WAV', () => {
  it('wraps PCM and measures it', () => {
    const wav = wrapPcmAsWav([new Uint8Array(24_000), new Uint8Array(24_000)])
    const audio = toSpeechAudio(wav, URL_NAME)

    expect(audio.mediaType).toBe('audio/wav')
    expect(measureSpeechSeconds(audio)).toBe(1)
  })

  it.each([0, 0xFFFFFFFF])('repairs a streamed length of %d', (declared) => {
    const wav = wrapPcmAsWav([new Uint8Array(100)])

    new DataView(wav.buffer).setUint32(40, declared, true)
    new DataView(wav.buffer).setUint32(4, declared, true)

    const { bytes } = toSpeechAudio(wav, URL_NAME)
    const view = new DataView(bytes.buffer)

    expect(view.getUint32(40, true)).toBe(100)
    expect(view.getUint32(4, true)).toBe(136)
  })
})

describe('toSpeechAudio', () => {
  it('knows MP3 with and without a tag', () => {
    expect(toSpeechAudio(new TextEncoder().encode('ID3 sound'), URL_NAME))
      .toMatchObject({ mediaType: 'audio/mpeg' })

    const audio = toSpeechAudio(
      Uint8Array.from([0xFF, 0xFB, ...new Array(15_998).fill(0)]),
      URL_NAME,
    )

    expect(audio.mediaType).toBe('audio/mpeg')
    expect(measureSpeechSeconds(audio)).toBe(1)
  })

  it.each([
    ['an HTML page', new TextEncoder().encode('<html></html>')],
    ['nothing', new Uint8Array(0)],
    ['too much', new Uint8Array(12_000_001)],
  ])('refuses %s', (_name, bytes) => {
    expect(() => toSpeechAudio(bytes, URL_NAME))
      .toThrow(expect.objectContaining({ statusCode: 502 }))
  })
})

describe('postForAudio', () => {
  it('keeps the answer of a refusal and never the text', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(
      { error: { code: 'invalid_api_key' } },
      { status: 401 },
    )))

    const failure = await postForAudio(URL_NAME, {}, { text: 'SECRET' }, signal)
      .catch(exception => exception)

    expect(failure).toMatchObject({
      statusCode: 401,
      data: { error: { code: 'invalid_api_key' } },
      isRetryable: false,
    })
    expect(JSON.stringify(failure)).not.toContain('SECRET')
  })
})

describe('downloadSpeech', () => {
  it('reads an expected host over HTTPS only', async () => {
    const fetchMock = vi.fn(async () => new Response('sound'))

    vi.stubGlobal('fetch', fetchMock)

    const bytes = await downloadSpeech(
      'http://files.oss.aliyuncs.com/a.wav?sign=1',
      '.aliyuncs.com',
      signal,
    )

    expect(new TextDecoder().decode(bytes)).toBe('sound')
    expect(String(fetchMock.mock.calls[0]!.at(0)))
      .toBe('https://files.oss.aliyuncs.com/a.wav?sign=1')
    expect(fetchMock.mock.calls[0]!.at(1))
      .toMatchObject({ redirect: 'manual' })
  })

  it.each([
    'https://evil.test/a.wav',
    'https://aliyuncs.com.evil.test/a.wav',
    'https://evilaliyuncs.com/a.wav',
    'ftp://files.aliyuncs.com/a.wav',
  ])('refuses %s', async (address) => {
    const fetchMock = vi.fn()

    vi.stubGlobal('fetch', fetchMock)

    await expect(downloadSpeech(address, '.aliyuncs.com', signal))
      .rejects.toMatchObject({ statusCode: 502 })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('does not follow a redirect', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, {
      status: 302,
      headers: { location: 'https://evil.test' },
    })))

    await expect(downloadSpeech(
      'https://files.aliyuncs.com/a.wav',
      '.aliyuncs.com',
      signal,
    )).rejects.toMatchObject({ statusCode: 502 })
  })
})
