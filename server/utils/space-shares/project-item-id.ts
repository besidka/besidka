import {
  decodeArtifactId,
  encodeArtifactId,
} from '~~/server/utils/artifacts/store'

const ITEM_ID_PREFIX = 'item'

/**
 * The id of an item of a project (BES-826). The prefix tells it from the id
 * of an artifact, because one viewer opens both.
 */
export function encodeProjectItemId(id: number): string {
  return `${ITEM_ID_PREFIX}${encodeArtifactId(id)}`
}

export function decodeProjectItemId(publicId: string): number | null {
  return publicId.startsWith(ITEM_ID_PREFIX)
    ? decodeArtifactId(publicId.slice(ITEM_ID_PREFIX.length))
    : null
}

/**
 * Saved progress and AI requests are counted by the number of an artifact. An
 * item uses the same tables with its own number below zero, so the two never
 * meet.
 */
export function toItemStorageId(itemId: number): number {
  return -itemId
}
