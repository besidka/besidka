import { afterEach, describe, expect, it, vi } from 'vitest'
import { decodeSpeech } from '~/utils/voice-chat/decode-speech'

describe('decodeSpeech', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('decodes at the rate of the player', async () => {
    const rates: number[] = []

    vi.stubGlobal('OfflineAudioContext', class {
      constructor(_channels: number, _length: number, rate: number) {
        rates.push(rate)
      }

      decodeAudioData = async () => ({
        getChannelData: () => new Float32Array([0, 0.5]),
      })
    })

    expect([...await decodeSpeech(new ArrayBuffer(4))]).toEqual([0, 0.5])
    expect(rates).toEqual([24_000])
  })
})
