import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'
import { HIDDEN_FILE_MEDIA_TYPE } from '../../../shared/utils/files'
import {
  getAiImageBadge,
  getFilePartName,
  getGenerateImageOutput,
  getImageGenerationFailureText,
  GENERATED_IMAGE_CAROUSEL_MIN,
  getGeneratedImageGallery,
  groupGeneratedImageParts,
  isAssistantGeneratedImageFilePart,
  isVisibleGenerateImageToolPart,
  resolveAssistantGeneratedImageDisplay,
  resolveGeneratedImagePreview,
  shouldFitMessageBubble,
  shouldRenderGenerateImageToolPart,
} from '../../../app/utils/generated-images'

function createReadyPart(
  provider: string = 'openai',
  model: string = 'gpt-image-2',
) {
  return {
    type: 'tool-generate_image',
    state: 'output-available',
    output: {
      status: 'ready',
      provider,
      model,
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
}

describe('generated image utils', () => {
  it('recognizes image generation tool parts and outputs', () => {
    const part = createReadyPart()

    expect(isVisibleGenerateImageToolPart(part)).toBe(true)
    expect(getGenerateImageOutput(part)).toEqual(part.output)
    expect(isVisibleGenerateImageToolPart({ type: 'text' })).toBe(false)
  })

  it.each([
    { provider: 'openai', model: 'gpt-image-2' },
    { provider: 'google', model: 'gemini-3-pro-image' },
    { provider: 'xai', model: 'grok-imagine-image-2.0' },
  ])(
    'recognizes a ready $provider-origin image tool part',
    ({ provider, model }) => {
      const part = createReadyPart(provider, model)

      expect(isVisibleGenerateImageToolPart(part)).toBe(true)
      expect(getGenerateImageOutput(part)).toEqual(part.output)
    },
  )

  it('rejects a ready output from a provider outside the allowlist', () => {
    const part = createReadyPart('anthropic', 'claude-opus-5')

    expect(getGenerateImageOutput(part)).toBeNull()
    expect(isVisibleGenerateImageToolPart(part)).toBe(false)
  })

  it('derives safe URLs instead of trusting tool output URLs', () => {
    const part = createReadyPart()

    part.output.file.url = 'javascript:alert(1)'
    part.output.file.downloadUrl = 'javascript:alert(2)'

    const output = getGenerateImageOutput(part)

    expect(output?.status === 'ready' && output.file.url)
      .toBe('/files/generated.webp')
    expect(output?.status === 'ready' && output.file.downloadUrl)
      .toBe('/files/generated.webp?download=1')
  })

  it('renders an in-progress tool part', () => {
    const part = {
      type: 'tool-generate_image',
      state: 'output-available',
      output: { status: 'saving' },
    }
    const message = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [part],
    } as unknown as UIMessage

    expect(shouldRenderGenerateImageToolPart(message, part)).toBe(true)
  })

  it('avoids duplicating a ready tool result and persisted file part', () => {
    const part = createReadyPart()
    const message = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [
        part,
        {
          type: 'file',
          mediaType: 'image/webp',
          filename: 'generated.webp',
          url: '/files/generated.webp?version=1',
        },
      ],
    } as unknown as UIMessage

    expect(shouldRenderGenerateImageToolPart(message, part)).toBe(false)
  })

  it('hides a failed tool part when a sibling call already succeeded', () => {
    const readyPart = createReadyPart()
    const failedPart = {
      type: 'tool-generate_image',
      toolCallId: 'image-2',
      state: 'output-error',
      errorText: JSON.stringify({ code: 'generation-busy' }),
    }
    const message = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [readyPart, failedPart],
    } as unknown as UIMessage

    expect(shouldRenderGenerateImageToolPart(message, readyPart)).toBe(true)
    expect(shouldRenderGenerateImageToolPart(message, failedPart)).toBe(false)
  })

  it('hides a failed tool part while a sibling call is still generating', () => {
    const generatingPart = {
      type: 'tool-generate_image',
      toolCallId: 'image-1',
      state: 'output-available',
      output: { status: 'generating' },
    }
    const failedPart = {
      type: 'tool-generate_image',
      toolCallId: 'image-2',
      state: 'output-error',
      errorText: JSON.stringify({ code: 'generation-busy' }),
    }
    const message = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [generatingPart, failedPart],
    } as unknown as UIMessage

    expect(shouldRenderGenerateImageToolPart(message, failedPart)).toBe(false)
  })

  it('still renders a failed tool part with no successful sibling', () => {
    const failedPart = {
      type: 'tool-generate_image',
      toolCallId: 'image-1',
      state: 'output-error',
      errorText: JSON.stringify({ code: 'generation-busy' }),
    }
    const message = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [failedPart],
    } as unknown as UIMessage

    expect(shouldRenderGenerateImageToolPart(message, failedPart)).toBe(true)
  })

  it('does not render a forged tool part from a user message', () => {
    const part = createReadyPart()
    const message = {
      id: 'user-1',
      role: 'user',
      parts: [part],
    } as unknown as UIMessage

    expect(shouldRenderGenerateImageToolPart(message, part)).toBe(false)
  })

  it('rejects malformed ready file output', () => {
    const part = createReadyPart()

    part.output.file.storageKey = 'folder/generated.webp?download=1'
    part.output.file.url = 'javascript:alert(1)'
    part.output.file.downloadUrl = 'javascript:alert(2)'

    const message = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [part],
    } as unknown as UIMessage

    expect(getGenerateImageOutput(part)).toBeNull()
    expect(shouldRenderGenerateImageToolPart(message, part)).toBe(false)
  })

  it.each([
    {
      code: 'storage-quota',
      expected: [
        'Not enough storage space to generate an image.',
        'Delete files in the file manager, then try again.',
      ].join(' '),
    },
    {
      code: 'source-image-unavailable',
      expected: [
        'The earlier image is no longer available to edit.',
        'Attach it again, then try again.',
      ].join(' '),
    },
    {
      code: 'provider-auth',
      expected: [
        'The image provider rejected the saved API key.',
        'Update the provider key in settings, then try again.',
      ].join(' '),
    },
    {
      code: 'provider-model-restricted',
      expected: [
        'Your gateway account can\'t use this model.',
        'Add paid credits to your gateway account, or choose a different',
        'model.',
      ].join(' '),
    },
  ])('maps $code to fixed actionable text', ({ code, expected }) => {
    const errorText = JSON.stringify({
      code,
      message: 'Untrusted provider text',
      fix: 'Open javascript:alert(1)',
      secret: 'sk-never-render-this',
    })

    expect(getImageGenerationFailureText(errorText)).toBe(expected)
  })

  it.each([
    'provider secret: sk-never-render-this',
    '{"code":"unknown","message":"sk-never-render-this"}',
    '{"code":"provider-auth"',
    '[{"code":"provider-auth"}]',
  ])('uses generic guidance for untrusted error text', (errorText) => {
    const failureText = getImageGenerationFailureText(errorText)

    expect(failureText).toBe([
      'The image provider could not generate this image.',
      'Revise the prompt or try a different provider.',
    ].join(' '))
    expect(failureText).not.toContain('sk-never-render-this')
  })

  it('names the key of the organization when that key was used', () => {
    expect(getImageGenerationFailureText(JSON.stringify({
      code: 'provider-auth',
      keyOwner: 'organization',
    }))).toContain('Ask an owner or admin of the organization')
  })

  it('appends a support reference when the error carries a request id', () => {
    const errorText = JSON.stringify({
      code: 'provider-auth',
      message: 'Untrusted provider text',
      requestId: 'cf-ray-abc123',
    })

    const failureText = getImageGenerationFailureText(errorText)

    expect(failureText).toContain(
      'The image provider rejected the saved API key.',
    )
    expect(failureText).toMatch(/ \(ref: [\w.:-]+\)$/)
    expect(failureText).toContain('(ref: cf-ray-abc123)')
  })

  it('prefers the provider request id over the platform request id', () => {
    const errorText = JSON.stringify({
      code: 'provider-auth',
      requestId: 'cf-ray-abc123',
      providerRequestId: 'openai-req-456',
    })

    expect(getImageGenerationFailureText(errorText))
      .toContain('(ref: openai-req-456)')
  })

  it('ignores a malformed or oversized request id', () => {
    const errorText = JSON.stringify({
      code: 'provider-auth',
      requestId: '<script>alert(1)</script>',
    })

    const failureText = getImageGenerationFailureText(errorText)

    expect(failureText).not.toContain('ref:')
    expect(failureText).not.toContain('<script>')
  })

  it('fits an assistant bubble containing only an image file part', () => {
    const message = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [
        {
          type: 'step-start',
        },
        {
          type: 'file',
          mediaType: 'image/webp',
          filename: 'generated.webp',
          url: '/files/generated.webp',
        },
      ],
    } as unknown as UIMessage

    expect(shouldFitMessageBubble(message)).toBe(true)
  })

  it('keeps a bubble with text and an image at its normal width', () => {
    const message = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [
        {
          type: 'text',
          text: 'Here is your image',
        },
        {
          type: 'file',
          mediaType: 'image/webp',
          filename: 'generated.webp',
          url: '/files/generated.webp',
        },
      ],
    } as unknown as UIMessage

    expect(shouldFitMessageBubble(message)).toBe(false)
  })

  it('keeps text-only and non-image file bubbles at their normal width', () => {
    const textMessage = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [{
        type: 'text',
        text: 'Here is your image',
      }],
    } as unknown as UIMessage
    const fileMessage = {
      id: 'assistant-2',
      role: 'assistant',
      parts: [{
        type: 'file',
        mediaType: 'application/pdf',
        filename: 'report.pdf',
        url: '/files/report.pdf',
      }],
    } as unknown as UIMessage

    expect(shouldFitMessageBubble(textMessage)).toBe(false)
    expect(shouldFitMessageBubble(fileMessage)).toBe(false)
  })

  it('fits an assistant bubble containing only a hidden-file placeholder', () => {
    const message = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [{
        type: 'file',
        mediaType: HIDDEN_FILE_MEDIA_TYPE,
        filename: undefined,
        url: '',
      }],
    } as unknown as UIMessage

    expect(shouldFitMessageBubble(message)).toBe(true)
  })

  it('never fits a user message even if it only carries an image', () => {
    const message = {
      id: 'user-1',
      role: 'user',
      parts: [{
        type: 'file',
        mediaType: 'image/webp',
        filename: 'upload.webp',
        url: '/files/upload.webp',
      }],
    } as unknown as UIMessage

    expect(shouldFitMessageBubble(message)).toBe(false)
  })
})

describe('isAssistantGeneratedImageFilePart', () => {
  it('treats any image file part on an assistant message as generated '
    + 'output, marked or not', () => {
    const assistant = { role: 'assistant' } as UIMessage

    expect(isAssistantGeneratedImageFilePart(assistant, {
      type: 'file',
      mediaType: 'image/png',
      url: 'data:image/png;base64,AAAA',
    })).toBe(true)
    expect(isAssistantGeneratedImageFilePart(assistant, {
      type: 'file',
      mediaType: 'image/webp',
      url: '/files/generated.webp?generated=1',
    })).toBe(true)
    expect(isAssistantGeneratedImageFilePart(assistant, {
      type: 'file',
      mediaType: 'image/webp',
      url: '/files/generated.webp',
    })).toBe(true)
  })

  it('never claims a user attachment or a non-image assistant file', () => {
    const user = { role: 'user' } as UIMessage
    const assistant = { role: 'assistant' } as UIMessage

    expect(isAssistantGeneratedImageFilePart(user, {
      type: 'file',
      mediaType: 'image/png',
      url: '/files/upload.png',
    })).toBe(false)
    expect(isAssistantGeneratedImageFilePart(assistant, {
      type: 'file',
      mediaType: 'application/pdf',
      url: '/files/report.pdf',
    })).toBe(false)
    expect(isAssistantGeneratedImageFilePart(assistant, {
      type: 'file',
      mediaType: HIDDEN_FILE_MEDIA_TYPE,
      url: '',
    })).toBe(false)
    expect(isAssistantGeneratedImageFilePart(assistant, {
      type: 'text',
      text: 'hello',
    })).toBe(false)
  })
})

describe('getFilePartName', () => {
  it('prefers the part\'s own file name', () => {
    expect(getFilePartName({
      filename: 'chart.png',
      providerMetadata: { besidka: { filename: 'other.png' } },
    })).toBe('chart.png')
  })

  it('reads the name a Run code file streams in its metadata', () => {
    expect(getFilePartName({
      providerMetadata: { besidka: { filename: 'krok_s13.jpg' } },
    })).toBe('krok_s13.jpg')
  })

  it('returns nothing for a blank or missing name', () => {
    expect(getFilePartName({ filename: '  ' })).toBeUndefined()
    expect(getFilePartName({
      providerMetadata: { besidka: { filename: 42 } },
    })).toBeUndefined()
    expect(getFilePartName({})).toBeUndefined()
  })
})

describe('resolveAssistantGeneratedImageDisplay', () => {
  it('shows a streaming Run code image under its real name', () => {
    const display = resolveAssistantGeneratedImageDisplay({
      type: 'file',
      mediaType: 'image/jpeg',
      url: '/files/abc-krok_s13.jpg?generated=1',
      providerMetadata: { besidka: { filename: 'krok_s13.jpg' } },
    } as never)

    expect(display?.name).toBe('krok_s13.jpg')
  })

  it('uses a well-formed data: URL directly for both display and '
    + 'download', () => {
    const display = resolveAssistantGeneratedImageDisplay({
      type: 'file',
      mediaType: 'image/webp',
      filename: undefined,
      url: 'data:image/webp;base64,AAAA',
    } as never)

    expect(display).toEqual({
      imageUrl: 'data:image/webp;base64,AAAA',
      downloadUrl: 'data:image/webp;base64,AAAA',
      name: 'generated-image.webp',
    })
  })

  it('names a streamed Run code image by the name the server sent',
    () => {
      const display = resolveAssistantGeneratedImageDisplay({
        type: 'file',
        mediaType: 'image/png',
        url: '/files/abc.png',
        providerMetadata: { besidka: { filename: 'chart-blue.png' } },
      } as never)

      expect(display?.name).toBe('chart-blue.png')
    })

  it('rejects a data: URL whose media type is not an accepted image type',
    () => {
      const display = resolveAssistantGeneratedImageDisplay({
        type: 'file',
        mediaType: 'image/svg+xml',
        filename: undefined,
        url: 'data:image/svg+xml;base64,AAAA',
      } as never)

      expect(display).toBeNull()
    })

  it('resolves a persisted /files/ URL through getSafeFileLinks, keeping '
    + 'the filename and query', () => {
    const display = resolveAssistantGeneratedImageDisplay({
      type: 'file',
      mediaType: 'image/webp',
      filename: 'sunset.webp',
      url: '/files/sunset.webp?generated=1',
    } as never)

    expect(display).toEqual({
      imageUrl: '/files/sunset.webp?generated=1',
      downloadUrl: '/files/sunset.webp?generated=1&download=1',
      name: 'sunset.webp',
    })
  })

  it('returns null for a URL getSafeFileLinks cannot turn into a safe '
    + 'link', () => {
    const display = resolveAssistantGeneratedImageDisplay({
      type: 'file',
      mediaType: 'image/png',
      filename: 'forged.png',
      url: 'javascript:alert(1)',
    } as never)

    expect(display).toBeNull()
  })
})

function imageFilePart(name: string) {
  return {
    type: 'file',
    mediaType: 'image/png',
    filename: name,
    url: `/files/${name}?generated=1`,
  }
}

describe('groupGeneratedImageParts', () => {
  const assistant = { role: 'assistant' as const }

  it('leaves fewer images than the carousel minimum as single cards', () => {
    const parts = [
      { type: 'text', text: 'Two crops' },
      imageFilePart('a.png'),
      imageFilePart('b.png'),
    ]
    const grouped = groupGeneratedImageParts(
      assistant,
      parts,
      ['part-0', 'part-1', 'part-2'],
    )

    expect(GENERATED_IMAGE_CAROUSEL_MIN).toBe(3)
    expect(grouped.parts).toEqual(parts)
    expect(grouped.keys).toEqual(['part-0', 'part-1', 'part-2'])
    expect(grouped.carousels.size).toBe(0)
  })

  it('puts every image into one carousel at the first image', () => {
    const text = { type: 'text', text: 'Crops' }
    const first = imageFilePart('a.png')
    const second = imageFilePart('b.png')
    const later = { type: 'text', text: 'And one more' }
    const third = imageFilePart('c.png')
    const document = { type: 'data-document', data: {} }
    const grouped = groupGeneratedImageParts(
      assistant,
      [text, first, second, later, third, document],
      ['part-0', 'part-1', 'part-2', 'part-3', 'part-4', 'card-5'],
    )

    expect(grouped.parts).toEqual([text, first, later, document])
    expect(grouped.keys).toEqual(['part-0', 'part-1', 'part-3', 'card-5'])
    expect(grouped.carousels.get(first)).toEqual([first, second, third])
  })

  it('never groups user images, hidden files or tool image parts', () => {
    const userParts = [
      imageFilePart('a.png'),
      imageFilePart('b.png'),
      imageFilePart('c.png'),
    ]
    const hidden = {
      type: 'file',
      mediaType: HIDDEN_FILE_MEDIA_TYPE,
      url: '/files/hidden',
    }
    const toolParts = [
      createReadyPart(),
      createReadyPart(),
      imageFilePart('a.png'),
      imageFilePart('b.png'),
      hidden,
    ]

    expect(groupGeneratedImageParts(
      { role: 'user' },
      userParts,
      ['part-0', 'part-1', 'part-2'],
    ).carousels.size).toBe(0)
    expect(groupGeneratedImageParts(
      assistant,
      toolParts,
      ['part-0', 'part-1', 'part-2', 'part-3', 'part-4'],
    ).carousels.size).toBe(0)
  })
})

describe('getGeneratedImageGallery', () => {
  it('lists the ready images of a reply in part order', () => {
    const first = imageFilePart('a.png')
    const ready = createReadyPart()
    const second = imageFilePart('b.png')
    const parts = [
      { type: 'text', text: 'Images' },
      first,
      { type: 'tool-generate_image', state: 'input-available' },
      ready,
      { type: 'file', mediaType: 'image/png', url: 'javascript:alert(1)' },
      second,
    ]

    expect(getGeneratedImageGallery({ role: 'assistant' }, parts))
      .toEqual([first, ready, second])
    expect(groupGeneratedImageParts(
      { role: 'assistant' },
      parts,
      parts.map((_part, index) => `part-${index}`),
    ).gallery).toEqual([first, ready, second])
    expect(getGeneratedImageGallery({ role: 'user' }, parts)).toEqual([])
  })

  it('resolves the full-size view of a tool image and a file image', () => {
    expect(resolveGeneratedImagePreview(
      { role: 'assistant' },
      imageFilePart('a.png'),
    )).toEqual({
      imageUrl: '/files/a.png?generated=1',
      downloadUrl: expect.stringContaining('download=1'),
      name: 'a.png',
    })
    expect(resolveGeneratedImagePreview(
      { role: 'assistant' },
      createReadyPart(),
    )?.imageUrl).toMatch(/^\/files\//)
  })
})

describe('shouldFitMessageBubble with a carousel', () => {
  it('keeps the bubble wide when the images become a carousel', () => {
    const message = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [
        { type: 'step-start' },
        imageFilePart('a.png'),
        imageFilePart('b.png'),
        imageFilePart('c.png'),
      ],
    } as unknown as UIMessage

    expect(shouldFitMessageBubble(message)).toBe(false)
  })
})

describe('getAiImageBadge', () => {
  it('says "Edited with AI" for an image made from the user\'s image', () => {
    expect(getAiImageBadge(true).label).toBe('Edited with AI')
    expect(getAiImageBadge(false).label).toBe('AI-generated')
  })

  it('marks a file image made from the user\'s image as edited', () => {
    expect(resolveAssistantGeneratedImageDisplay({
      type: 'file',
      mediaType: 'image/png',
      filename: 'crop.png',
      url: '/files/crop.png?generated=1&edited=1',
    })?.isEdited).toBe(true)
  })
})
