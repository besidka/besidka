import {
  createPcmResampler,
  encodePcm,
  PCM_SAMPLE_RATE,
} from '~/utils/voice-chat/pcm'
import captureWorkletUrl from '~/utils/voice-input/capture-worklet.js?url'
import type { VoiceInputFrame } from '~/utils/voice-input/vad'

/** Few messages, and a delay that nobody hears. */
const CHUNK_SAMPLES = PCM_SAMPLE_RATE * 0.06

export interface PcmCapture {
  stop: () => void
}

/**
 * Reads the microphone as 24 kHz sound for a voice provider that takes it
 * over a socket. The tracks stay open: the call stops them.
 */
export async function startPcmCapture(
  context: AudioContext,
  microphone: MediaStream,
  onChunk: (base64: string) => void,
): Promise<PcmCapture> {
  await context.audioWorklet.addModule(captureWorkletUrl)

  const resample = createPcmResampler(context.sampleRate)
  const source = context.createMediaStreamSource(microphone)
  const node = new AudioWorkletNode(context, 'voice-input-capture', {
    numberOfInputs: 1,
    numberOfOutputs: 0,
    channelCount: 1,
    channelCountMode: 'explicit',
  })
  let frames: Float32Array[] = []
  let length = 0

  node.port.onmessage = (event: MessageEvent<VoiceInputFrame>) => {
    const frame = resample(event.data.samples)

    frames.push(frame)
    length += frame.length

    if (length < CHUNK_SAMPLES) {
      return
    }

    const chunk = new Float32Array(length)
    let offset = 0

    for (const part of frames) {
      chunk.set(part, offset)
      offset += part.length
    }

    frames = []
    length = 0
    onChunk(encodePcm(chunk))
  }
  source.connect(node)

  return {
    stop() {
      node.port.onmessage = null
      node.port.postMessage('stop')
      node.disconnect()
      source.disconnect()
    },
  }
}
