import { FEEDBACK_ID_PREFIX } from '#shared/utils/feedback'
import {
  decodePublicId,
  encodePublicId,
} from '~~/server/utils/custom-db-types'

export function encodeFeedbackId(id: number): string {
  return `${FEEDBACK_ID_PREFIX}${encodePublicId(id)}`
}

/**
 * The internal id of an `fb_` reference, or null when the reference is not
 * one this server issued.
 */
export function decodeFeedbackId(publicId: string): number | null {
  if (typeof publicId !== 'string' || !publicId.startsWith(FEEDBACK_ID_PREFIX)) {
    return null
  }

  const encoded = publicId.slice(FEEDBACK_ID_PREFIX.length)

  try {
    const id = decodePublicId(encoded)

    if (!Number.isSafeInteger(id) || id <= 0) {
      return null
    }

    return encodePublicId(id) === encoded ? id : null
  } catch {
    return null
  }
}
