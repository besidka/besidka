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

export function readSpeechUsage(headers: Headers): ReadAloudUsage | null {
  const header = headers.get(READ_ALOUD_USAGE_HEADER)

  try {
    return header ? JSON.parse(header) as ReadAloudUsage : null
  } catch {
    return null
  }
}

/**
 * Asks a route of ours for a sound. It is plain `fetch`, because `$fetch`
 * with a binary answer also reads the error as binary, and then the reason
 * is lost. The thrown error has the shape that `parseError` expects.
 */
export async function requestSpeech(
  url: string,
  body: object,
  signal: AbortSignal,
): Promise<Response> {
  const response = await fetch(url, {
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

  return response
}

/** Asks for the sound of one piece of a saved reply. */
export async function fetchReadAloudSpeech(
  body: ReadAloudSpeechRequest,
  signal: AbortSignal,
): Promise<ReadAloudSpeech> {
  const response = await requestSpeech(
    '/api/v1/read-aloud/speech',
    body,
    signal,
  )

  return {
    url: URL.createObjectURL(await response.blob()),
    pieces: Number(response.headers.get(READ_ALOUD_PIECES_HEADER)) || 1,
    usage: readSpeechUsage(response.headers),
  }
}
