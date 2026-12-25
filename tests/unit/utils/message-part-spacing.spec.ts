import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'
import { orderOutputCardPartsLast } from '../../../app/utils/artifact-parts'
import {
  getTextContinuations,
  isCardMessagePart,
} from '../../../app/utils/message-part-spacing'

const text = { type: 'text', text: 'Here is the answer.' }
const imageTool = {
  type: 'tool-generate_image',
  state: 'output-available',
  output: {
    status: 'ready',
    provider: 'openai',
    model: 'gpt-image-2',
    file: {
      id: 'file-1',
      storageKey: 'generated.webp',
      name: 'generated.webp',
      size: 2048,
      type: 'image/webp',
      source: 'assistant',
      url: '/files/generated.webp',
      downloadUrl: '/files/generated.webp?download=1',
    },
  },
}
const gatewayImage = {
  type: 'file',
  mediaType: 'image/webp',
  url: '/files/generated.webp',
}
const artifact = { type: 'tool-create_artifact', state: 'output-available' }
const document = { type: 'tool-create_document', state: 'output-available' }
const documentData = { type: 'data-document', data: {} }
const codeExecution = { type: 'tool-code_execution', state: 'output-available' }

function messageOf(parts: unknown[]): UIMessage {
  return { id: 'm1', role: 'assistant', parts } as unknown as UIMessage
}

function continuations(parts: unknown[]): boolean[] {
  const message = messageOf(parts)

  return getTextContinuations(message, message.parts)
}

describe('isCardMessagePart', () => {
  it.each([
    ['a generated image tool part', imageTool],
    ['a gateway image file part', gatewayImage],
    ['an artifact card', artifact],
    ['a document tool part', document],
    ['a document data part', documentData],
  ])('treats %s as a card', (_name, part) => {
    expect(isCardMessagePart(messageOf([part]), part)).toBe(true)
  })

  it('treats text, reasoning, skill and Run code parts as no card', () => {
    for (const part of [
      text,
      codeExecution,
      { type: 'reasoning', text: 'Thinking' },
      { type: 'data-skill-activation', data: {} },
      { type: 'tool-activate_skill' },
    ]) {
      expect(isCardMessagePart(messageOf([part]), part)).toBe(false)
    }
  })
})

describe('getTextContinuations', () => {
  it('joins texts that follow each other', () => {
    expect(continuations([text, text, text])).toEqual([false, true, true])
  })

  it('looks past parts that show nothing', () => {
    const hidden = [
      { type: 'step-start' },
      { type: 'source-url', url: 'https://example.com' },
      { type: 'data-skill-activation', data: {} },
      { type: 'reasoning', text: 'Thinking' },
      { type: 'text', text: '  ' },
      codeExecution,
    ]

    for (const part of hidden) {
      expect(continuations([text, part, text])).toEqual([false, false, true])
    }
  })

  it.each([
    ['a generated image', imageTool],
    ['a gateway image', gatewayImage],
    ['an artifact card', artifact],
    ['a document card', document],
    ['a document data part', documentData],
    ['an error', { type: 'text', text: '', error: { message: 'Failed' } }],
  ])('starts a new block around %s', (_name, card) => {
    expect(continuations([text, card, text])).toEqual([false, false, false])
  })

  it('returns nothing for a message without parts', () => {
    expect(continuations([])).toEqual([])
  })
})

describe('a created Google file card in an answer', () => {
  const createdFile = {
    type: 'tool-google__drive_create_file',
    toolCallId: 'call_1',
    state: 'output-available',
    input: { name: 'Plan', kind: 'document', content: '# Plan' },
    output: {
      references: [{
        id: 'abcdefghij1234567890',
        kind: 'file',
        title: 'Plan',
      }],
    },
  }
  const waitingFile = { ...createdFile, state: 'approval-requested' }

  it('renders after the answer text', () => {
    expect(orderOutputCardPartsLast([createdFile, text]))
      .toEqual([text, createdFile])
  })

  it('is a card only once the call is confirmed', () => {
    expect(isCardMessagePart(messageOf([createdFile]), createdFile)).toBe(true)
    expect(isCardMessagePart(messageOf([waitingFile]), waitingFile))
      .toBe(false)
  })
})
