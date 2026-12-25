import type { VoiceInputFrame } from '~/utils/voice-input/vad'

export type VoiceInputCaptureEnd = 'track-ended' | 'context-closed'

export interface VoiceInputCaptureHandle {
  sampleRate: number
  stop: () => Promise<void>
}

export interface VoiceInputCaptureOptions {
  onFrame: (frame: VoiceInputFrame) => void
  onEnd: (reason: VoiceInputCaptureEnd) => void
  workletUrl: string
}

type AudioSessionNavigator = Navigator & {
  audioSession?: { type: string }
}

export class VoiceInputPermissionError extends Error {
  constructor(
    message: string,
    readonly reason: 'denied' | 'unavailable' | 'busy',
  ) {
    super(message)
  }
}

export function isVoiceInputCaptureSupported(): boolean {
  return typeof window !== 'undefined'
    && !!navigator.mediaDevices?.getUserMedia
    && typeof AudioWorkletNode !== 'undefined'
    && window.isSecureContext
}

function setAudioSession(type: string) {
  const audioSession = (navigator as AudioSessionNavigator).audioSession

  if (!audioSession) {
    return
  }

  try {
    audioSession.type = type
  } catch {
    return
  }
}

/**
 * Creates the AudioContext synchronously, so it must be called straight
 * from the tap or key handler: Safari keeps a context created later
 * suspended. Resolving it later is fine.
 */
export function createVoiceInputAudioContext(): AudioContext {
  const context = new AudioContext()

  if (context.state === 'suspended') {
    context.resume().catch(() => {})
  }

  return context
}

/**
 * Asks for the microphone. The caller stops the tracks and then calls
 * `releaseVoiceAudioSession`. Shared by dictation and voice chats.
 */
export async function openVoiceMicrophone(): Promise<MediaStream> {
  setAudioSession('play-and-record')

  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    })
  } catch (exception) {
    setAudioSession('auto')

    const name = exception instanceof DOMException ? exception.name : ''

    if (name === 'NotAllowedError' || name === 'SecurityError') {
      throw new VoiceInputPermissionError(
        'Microphone access is blocked',
        'denied',
      )
    }

    if (name === 'NotReadableError' || name === 'AbortError') {
      throw new VoiceInputPermissionError(
        'The microphone is in use by another app',
        'busy',
      )
    }

    throw new VoiceInputPermissionError(
      'No microphone was found',
      'unavailable',
    )
  }
}

export function releaseVoiceAudioSession(): void {
  setAudioSession('auto')
}

/**
 * Opens the microphone and streams about 30 ms frames to `onFrame`. Every
 * track is stopped and the context closed on `stop()`, so the browser's
 * microphone indicator goes off at once and no stream is kept warm.
 */
export async function startVoiceInputCapture(
  context: AudioContext,
  options: VoiceInputCaptureOptions,
): Promise<VoiceInputCaptureHandle> {
  let stream: MediaStream

  try {
    stream = await openVoiceMicrophone()
  } catch (exception) {
    await context.close().catch(() => {})

    throw exception
  }

  let isStopped = false

  async function stop() {
    if (isStopped) {
      return
    }

    isStopped = true
    node?.port.postMessage('stop')
    node?.disconnect()
    source?.disconnect()

    for (const track of stream.getTracks()) {
      track.stop()
    }

    setAudioSession('auto')
    await context.close().catch(() => {})
  }

  let node: AudioWorkletNode | null = null
  let source: MediaStreamAudioSourceNode | null = null

  try {
    await context.audioWorklet.addModule(options.workletUrl)

    if (context.state === 'suspended') {
      await context.resume()
    }

    source = context.createMediaStreamSource(stream)
    node = new AudioWorkletNode(context, 'voice-input-capture', {
      numberOfInputs: 1,
      numberOfOutputs: 0,
      channelCount: 1,
      channelCountMode: 'explicit',
    })
    node.port.onmessage = (event: MessageEvent<VoiceInputFrame>) => {
      if (!isStopped) {
        options.onFrame(event.data)
      }
    }
    source.connect(node)
  } catch (exception) {
    await stop()

    throw exception
  }

  for (const track of stream.getAudioTracks()) {
    track.addEventListener('ended', () => {
      if (!isStopped) {
        options.onEnd('track-ended')
      }
    })
  }

  context.addEventListener('statechange', () => {
    if (!isStopped && context.state !== 'running') {
      options.onEnd('context-closed')
    }
  })

  return { sampleRate: context.sampleRate, stop }
}
