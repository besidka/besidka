import type { ReadAloudUsage } from '#shared/types/read-aloud.d'
import {
  READ_ALOUD_PIECES_HEADER,
  READ_ALOUD_USAGE_HEADER,
} from '#shared/utils/read-aloud'

export interface ReadAloudSpeechRequest {
  chatSlug: string
  messageId: string
  piece: number
  model: string
}

export interface ReadAloudSpeech {
  url: string
  pieces: number
  usage: ReadAloudUsage | null
}

function readUsage(header: string | null): ReadAloudUsage | null {
  try {
    return header ? JSON.parse(header) as ReadAloudUsage : null
  } catch {
    return null
  }
}

/**
 * Asks for the sound of one piece. It is plain `fetch`, because `$fetch`
 * with a binary answer also reads the error as binary, and then the reason
 * is lost. The thrown error has the shape that `parseError` expects.
 */
export async function fetchReadAloudSpeech(
  body: ReadAloudSpeechRequest,
  signal: AbortSignal,
): Promise<ReadAloudSpeech> {
  const response = await fetch('/api/v1/read-aloud/speech', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })

  if (!response.ok) {
    let data: unknown

    try {
      data = await response.json()
    } catch {
      data = undefined
    }

    throw Object.assign(new Error('The voice could not read this reply'), {
      data,
      status: response.status,
    })
  }

  return {
    url: URL.createObjectURL(await response.blob()),
    pieces: Number(response.headers.get(READ_ALOUD_PIECES_HEADER)) || 1,
    usage: readUsage(response.headers.get(READ_ALOUD_USAGE_HEADER)),
  }
}
