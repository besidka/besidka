import { describe, expect, it } from 'vitest'
import type { ModelMessage } from 'ai'
import {
  REQUEST_IMAGES_MAX,
  countModelMessageImages,
  createRequestImageCounter,
} from '~~/server/utils/ai/request-images'

describe('countModelMessageImages', () => {
  it('counts image parts in content and in tool results', () => {
    const messages = [
      { role: 'system', content: 'Be brief.' },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Look' },
          { type: 'image', image: 'data' },
          { type: 'file', mediaType: 'image/png', data: 'data' },
          { type: 'file', mediaType: 'application/pdf', data: 'data' },
        ],
      },
      {
        role: 'tool',
        content: [{
          type: 'tool-result',
          toolCallId: 'call-1',
          toolName: 'view_images',
          output: {
            type: 'content',
            value: [
              { type: 'text', text: 'Image 1 of 2' },
              { type: 'file', mediaType: 'image/webp', data: 'data' },
              { type: 'image-data', data: 'data', mediaType: 'image/png' },
              { type: 'media', data: 'data', mediaType: 'audio/mpeg' },
            ],
          },
        }, {
          type: 'tool-result',
          toolCallId: 'call-2',
          toolName: 'other',
          output: { type: 'json', value: { image: 'not counted' } },
        }],
      },
    ] as unknown as ModelMessage[]

    expect(countModelMessageImages(messages)).toBe(4)
  })
})

describe('createRequestImageCounter', () => {
  it('shares what is left of the limit after the baseline', () => {
    const counter = createRequestImageCounter()

    counter.setBaseline(REQUEST_IMAGES_MAX - 3)
    counter.add(2)

    expect(counter.remaining()).toBe(1)

    counter.add(-1)

    expect(counter.remaining()).toBe(2)

    counter.add(5)

    expect(counter.remaining()).toBe(0)
  })

  it('never goes below zero added images', () => {
    const counter = createRequestImageCounter(5)

    counter.add(-3)

    expect(counter.remaining()).toBe(5)
  })
})
