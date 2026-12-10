import type { ModelMessage } from 'ai'

/**
 * The most images one model request may carry when a tool adds more. Past
 * 20 images in one request, Anthropic refuses every image with a side over
 * 2000 px, so the whole send fails with 400 (see
 * https://platform.claude.com/docs/en/build-with-claude/vision). Tools that
 * add images to the request (`view_images`, connector images) share this one
 * budget, so together with the images already in the history they never pass
 * it, whatever size the images are.
 */
export const REQUEST_IMAGES_MAX = 20

function isImageMediaType(value: unknown): boolean {
  return typeof value === 'string' && value.startsWith('image/')
}

function isImagePart(part: unknown): boolean {
  if (!part || typeof part !== 'object') {
    return false
  }

  const { type, mediaType } = part as { type?: unknown, mediaType?: unknown }

  if (type === 'image' || type === 'image-data' || type === 'image-url') {
    return true
  }

  return (type === 'file' || type === 'file-data' || type === 'media')
    && isImageMediaType(mediaType)
}

function countToolOutputImages(output: unknown): number {
  if (!output || typeof output !== 'object') {
    return 0
  }

  const { type, value } = output as { type?: unknown, value?: unknown }

  if (type !== 'content' || !Array.isArray(value)) {
    return 0
  }

  return value.filter(isImagePart).length
}

/**
 * Counts the images the model sees in these messages: image and image file
 * parts in user and assistant content, and image items in tool results with
 * `content` output.
 */
export function countModelMessageImages(
  messages: readonly ModelMessage[],
): number {
  let count = 0

  for (const message of messages) {
    if (!Array.isArray(message.content)) {
      continue
    }

    for (const part of message.content) {
      if (isImagePart(part)) {
        count += 1

        continue
      }

      if ((part as { type?: unknown }).type === 'tool-result') {
        count += countToolOutputImages((part as { output?: unknown }).output)
      }
    }
  }

  return count
}

/**
 * One counter per send for the images in the model request. The send sets
 * the baseline once it has built the model messages (history, kept images),
 * which is before any tool runs; tools then take from what is left and add
 * what they show. An `add` with a negative count gives images back when a
 * tool call replaces its own earlier result.
 */
export function createRequestImageCounter(max = REQUEST_IMAGES_MAX) {
  let baseline = 0
  let added = 0

  return {
    setBaseline(count: number) {
      baseline = Math.max(0, count)
    },
    remaining(): number {
      return Math.max(0, max - baseline - added)
    },
    add(count: number) {
      added = Math.max(0, added + count)
    },
  }
}

export type RequestImageCounter = ReturnType<typeof createRequestImageCounter>
