import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createSpeaker,
  FakeAudioContext,
} from '../../../setup/helpers/fake-voice-socket'
import {
  createPcmResampler,
  decodePcm,
  encodePcm,
  isSilentPcm,
  PCM_SAMPLE_RATE,
} from '~/utils/voice-chat/pcm'
import { createPcmPlayer } from '~/utils/voice-chat/pcm-player'

function createTone(rate: number, seconds: number, frequency = 440) {
  return Float32Array.from(
    { length: Math.round(rate * seconds) },
    (_, index) => Math.sin(2 * Math.PI * frequency * index / rate),
  )
}

describe('voice chat sound', () => {
  it.each([48_000, 44_100, 24_000, 16_000])(
    'turns %i Hz into 24 kHz without a jump between two frames',
    (rate) => {
      const tone = createTone(rate, 1)
      const resample = createPcmResampler(rate)
      const frame = Math.round(rate * 0.03)
      const output: number[] = []

      for (let start = 0; start < tone.length; start += frame) {
        output.push(...resample(tone.slice(start, start + frame)))
      }

      expect(Math.abs(output.length - PCM_SAMPLE_RATE)).toBeLessThan(4)

      const steps = output.slice(1).map((sample, index) => {
        return Math.abs(sample - output[index]!)
      })

      expect(Math.max(...steps)).toBeLessThan(0.13)
      expect(Math.max(...output)).toBeGreaterThan(0.95)
    },
  )

  it('survives the way to the provider and back', () => {
    const decoded = decodePcm(encodePcm(new Float32Array([0, 0.5, -1, 2])))

    expect(decoded.length).toBe(4)
    expect(decoded[1]).toBeCloseTo(0.5, 3)
    expect(decoded[2]).toBeCloseTo(-1, 3)
    expect(decoded[3]).toBeCloseTo(1, 3)
  })

  it('tells silence from speech', () => {
    expect(isSilentPcm(new Float32Array(10))).toBe(true)
    expect(isSilentPcm(createTone(24_000, 0.01))).toBe(false)
  })
})

describe('voice chat player', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  function createPlayer() {
    const context = new FakeAudioContext()
    const speaker = createSpeaker()
    const texts: string[] = []
    const player = createPcmPlayer({
      context: context as unknown as AudioContext,
      speaker: speaker as unknown as HTMLAudioElement,
      onText: text => texts.push(text),
      onTick: () => {},
      onBlocked: () => {},
    })

    return { context, speaker, texts, player }
  }

  const second = new Float32Array(PCM_SAMPLE_RATE).fill(0.5)

  it('names the words when they are heard, not when they come', async () => {
    const { player, texts } = createPlayer()

    player.play(second, 'One.')
    player.play(second, 'Two.')
    expect(texts).toEqual([])

    await vi.advanceTimersByTimeAsync(300)
    expect(texts).toEqual(['One.'])

    await vi.advanceTimersByTimeAsync(1_000)
    expect(texts).toEqual(['One.', 'Two.'])
  })

  it('goes on from the same moment after a pause', async () => {
    const { player, texts, context } = createPlayer()

    player.play(second, 'One.')
    player.play(second, 'Two.')
    await vi.advanceTimersByTimeAsync(600)
    player.pause()
    expect(context.getScheduledSeconds()).toBe(0)
    expect(player.getWaitingSeconds()).toBeCloseTo(1.5, 1)

    await vi.advanceTimersByTimeAsync(5_000)
    expect(texts).toEqual(['One.'])

    player.resume()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(texts).toEqual(['One.', 'Two.'])
  })

  it('forgets what was not heard', async () => {
    const { player, texts } = createPlayer()

    player.play(second, 'One.')
    player.play(second, 'Two.')
    await vi.advanceTimersByTimeAsync(300)
    player.clear()
    await vi.advanceTimersByTimeAsync(3_000)

    expect(texts).toEqual(['One.'])
    expect(player.getWaitingSeconds()).toBe(0)
  })

  it('sends silence while nothing plays, or an iPhone buzzes', () => {
    const { player, context } = createPlayer()
    const { silence } = context

    player.play(second, 'One.')
    player.clear()

    expect(silence.offset.value).toBe(0)
    expect(silence.connect)
      .toHaveBeenCalledWith({ stream: 'player-stream' })
    expect(silence.start).toHaveBeenCalled()
    expect(silence.disconnect).not.toHaveBeenCalled()

    player.stop()
    expect(silence.stop).toHaveBeenCalled()
    expect(silence.disconnect).toHaveBeenCalled()
  })

  it('lets the speaker go at the end', () => {
    const { player, speaker } = createPlayer()

    expect(speaker.srcObject).toBe('player-stream')
    player.stop()
    expect(speaker.srcObject).toBeNull()
    expect(speaker.pause).toHaveBeenCalled()
  })
})
