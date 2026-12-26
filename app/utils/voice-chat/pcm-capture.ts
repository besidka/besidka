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
 * Reads the microphone frame after frame, about 30 ms each, at the rate of
 * the context. The tracks stay open: the call stops them.
 */
export async function startFrameCapture(
  context: AudioContext,
  microphone: MediaStream,
  onFrame: (frame: VoiceInputFrame) => void,
): Promise<PcmCapture> {
  await context.audioWorklet.addModule(captureWorkletUrl)

  const source = context.createMediaStreamSource(microphone)
  const node = new AudioWorkletNode(context, 'voice-input-capture', {
    numberOfInputs: 1,
    numberOfOutputs: 0,
    channelCount: 1,
    channelCountMode: 'explicit',
  })

  node.port.onmessage = (event: MessageEvent<VoiceInputFrame>) => {
    onFrame(event.data)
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

/**
 * Reads the microphone as 24 kHz sound for a voice provider that takes it
 * over a socket.
 */
export async function startPcmCapture(
  context: AudioContext,
  microphone: MediaStream,
  onChunk: (base64: string) => void,
): Promise<PcmCapture> {
  const resample = createPcmResampler(context.sampleRate)
  let frames: Float32Array[] = []
  let length = 0

  return await startFrameCapture(context, microphone, ({ samples }) => {
    const frame = resample(samples)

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
  })
}
