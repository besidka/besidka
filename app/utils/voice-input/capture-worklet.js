/* global AudioWorkletProcessor, sampleRate, registerProcessor */

/**
 * Voice input capture worklet. Collects about 30 ms of mono samples at the
 * context's own rate and posts them with their RMS level to the main thread.
 * It never sends audio anywhere: the composer decides what becomes a phrase.
 */
const FRAME_SECONDS = 0.03

class VoiceInputCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.frameLength = Math.max(128, Math.round(sampleRate * FRAME_SECONDS))
    this.buffer = new Float32Array(this.frameLength)
    this.offset = 0
    this.active = true
    this.port.onmessage = (event) => {
      if (event.data === 'stop') {
        this.active = false
      }
    }
  }

  process(inputs) {
    if (!this.active) {
      return false
    }

    const channel = inputs[0] && inputs[0][0]

    if (!channel) {
      return true
    }

    let index = 0

    while (index < channel.length) {
      const count = Math.min(
        channel.length - index,
        this.frameLength - this.offset,
      )

      this.buffer.set(channel.subarray(index, index + count), this.offset)
      this.offset += count
      index += count

      if (this.offset === this.frameLength) {
        this.flush()
      }
    }

    return true
  }

  flush() {
    let sum = 0

    for (let index = 0; index < this.frameLength; index += 1) {
      sum += this.buffer[index] * this.buffer[index]
    }

    const samples = this.buffer.slice(0)

    this.port.postMessage(
      { samples, rms: Math.sqrt(sum / this.frameLength) },
      [samples.buffer],
    )
    this.offset = 0
  }
}

registerProcessor('voice-input-capture', VoiceInputCaptureProcessor)
