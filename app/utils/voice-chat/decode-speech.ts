import { PCM_SAMPLE_RATE } from '~/utils/voice-chat/pcm'

/**
 * Turns a WAV or MP3 file into the sound that the player of a call takes.
 * An offline context converts to its own rate while it decodes.
 */
export async function decodeSpeech(
  file: ArrayBuffer,
): Promise<Float32Array<ArrayBuffer>> {
  const context = new OfflineAudioContext(1, 1, PCM_SAMPLE_RATE)
  const buffer = await context.decodeAudioData(file)

  return new Float32Array(buffer.getChannelData(0))
}
