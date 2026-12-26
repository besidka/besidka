import { describe, expect, it } from 'vitest'
import {
  collectArtifactVersions,
  countArtifactLines,
  getArtifactPartModel,
  getRenderedPartKeys,
  isArtifactMessagePart,
  isGoogleCreatedFilePart,
  isOutputCardPart,
  orderOutputCardPartsLast,
  readArtifactFailureText,
} from '../../../app/utils/artifact-parts'

const OWNER_REPORTED_ERROR = {
  code: 'invalid-provider-output',
  message: 'The model sent an invalid tool call.',
  why: 'The model called update_artifact with input that does not match its schema.',
  fix: 'Retry the message, or pick another model.',
  status: 422,
  requestId: 'a57e4bba8acae3a',
  providerId: 'google',
  kind: 'invalid-tool-input',
}

const OUTPUT = {
  artifactId: 'art_1',
  version: 2,
  kind: 'html',
  title: 'Landing page',
}

describe('isArtifactMessagePart', () => {
  it('matches persisted and streaming artifact parts only', () => {
    expect(isArtifactMessagePart({ type: 'data-artifact', data: OUTPUT }))
      .toBe(true)
    expect(isArtifactMessagePart({ type: 'tool-create_artifact' })).toBe(true)
    expect(isArtifactMessagePart({ type: 'tool-update_artifact' })).toBe(true)
    expect(isArtifactMessagePart({ type: 'tool-generate_image' })).toBe(false)
    expect(isArtifactMessagePart({ type: 'text', text: 'x' })).toBe(false)
    expect(isArtifactMessagePart(null)).toBe(false)
  })
})

describe('getArtifactPartModel', () => {
  it('reads a persisted data-artifact part as ready', () => {
    expect(getArtifactPartModel({ type: 'data-artifact', data: OUTPUT }))
      .toMatchObject({
        state: 'ready',
        artifactId: 'art_1',
        version: 2,
        kind: 'html',
        title: 'Landing page',
        toolCallId: null,
      })
  })

  it('reads a streaming create call without any input yet', () => {
    expect(getArtifactPartModel({
      type: 'tool-create_artifact',
      toolCallId: 'call_1',
      state: 'input-streaming',
    })).toMatchObject({
      state: 'streaming',
      operation: 'create',
      toolCallId: 'call_1',
      artifactId: null,
      kind: null,
      title: '',
      content: '',
    })
  })

  it('reads partial input while streaming', () => {
    expect(getArtifactPartModel({
      type: 'tool-create_artifact',
      toolCallId: 'call_1',
      state: 'input-streaming',
      input: { kind: 'svg', title: 'Logo', content: '<svg>\n<g/>' },
    })).toMatchObject({
      state: 'streaming',
      kind: 'svg',
      title: 'Logo',
      content: '<svg>\n<g/>',
    })
  })

  it('reads a finished call from its output', () => {
    expect(getArtifactPartModel({
      type: 'tool-update_artifact',
      toolCallId: 'call_2',
      state: 'output-available',
      input: { artifactId: 'art_1', content: 'x' },
      output: OUTPUT,
    })).toMatchObject({
      state: 'ready',
      operation: 'update',
      toolCallId: 'call_2',
      artifactId: 'art_1',
      version: 2,
    })
  })

  it('reads a failed call with its error text', () => {
    expect(getArtifactPartModel({
      type: 'tool-create_artifact',
      toolCallId: 'call_3',
      state: 'output-error',
      input: { kind: 'html', title: 'Broken' },
      errorText: 'Too large',
    })).toMatchObject({
      state: 'failed',
      title: 'Broken',
      errorText: 'Too large',
    })
  })

  it('shows no failed card for a call the user denied', () => {
    expect(getArtifactPartModel({
      type: 'tool-create_artifact',
      toolCallId: 'call_3',
      state: 'output-denied',
      input: { kind: 'html', title: 'Quiz' },
      approval: { id: 'approval-1', approved: false },
    })).toBeNull()
  })

  it('reads the message and why of a serialized chat error', () => {
    const model = getArtifactPartModel({
      type: 'tool-update_artifact',
      toolCallId: 'call_4',
      state: 'output-error',
      input: { artifactId: 'art_1' },
      errorText: JSON.stringify(OWNER_REPORTED_ERROR),
    })

    expect(model).toMatchObject({
      state: 'failed',
      errorTitle: 'The model sent an invalid tool call.',
      errorText:
        'The model called update_artifact with input that does not match '
        + 'its schema.',
    })
  })

  it('falls back to the fix, then to the generic text', () => {
    expect(readArtifactFailureText(JSON.stringify({
      message: 'Rate limited.',
      fix: 'Try again later.',
    }))).toEqual({ title: 'Rate limited.', reason: 'Try again later.' })
    expect(readArtifactFailureText(JSON.stringify({
      message: 'Same.',
      why: 'Same.',
    }))).toEqual({ title: 'Same.', reason: '' })
    expect(readArtifactFailureText(JSON.stringify({ code: 'x' })))
      .toEqual({ title: '', reason: 'The artifact could not be saved.' })
  })

  it('keeps plain, malformed and oversized error text readable', () => {
    expect(readArtifactFailureText('Too large'))
      .toEqual({ title: '', reason: 'Too large' })
    expect(readArtifactFailureText('{not json'))
      .toEqual({ title: '', reason: '{not json' })
    expect(readArtifactFailureText(undefined))
      .toEqual({ title: '', reason: 'The artifact could not be saved.' })
    expect(readArtifactFailureText(`{"message":"${'x'.repeat(5000)}"}`).title)
      .toBe('')
  })

  it('rejects malformed output and unknown kinds', () => {
    expect(getArtifactPartModel({
      type: 'tool-create_artifact',
      state: 'output-available',
      output: { artifactId: 1 },
    })).toBeNull()
    expect(getArtifactPartModel({
      type: 'data-artifact',
      data: { ...OUTPUT, kind: 'python' },
    })).toBeNull()
    expect(getArtifactPartModel({
      type: 'tool-create_artifact',
      state: 'input-streaming',
      input: { kind: 'python', title: 'x' },
    })).toMatchObject({ kind: null })
  })
})

describe('countArtifactLines', () => {
  it('counts lines of streamed content', () => {
    expect(countArtifactLines('')).toBe(0)
    expect(countArtifactLines('a')).toBe(1)
    expect(countArtifactLines('a\nb\nc')).toBe(3)
  })
})

describe('collectArtifactVersions', () => {
  it('collects distinct referenced versions per artifact', () => {
    const versions = collectArtifactVersions([
      { parts: [{ type: 'data-artifact', data: { ...OUTPUT, version: 3 } }] },
      { parts: [{ type: 'text', text: 'hi' }] },
      {
        parts: [
          { type: 'data-artifact', data: { ...OUTPUT, version: 1 } },
          { type: 'data-artifact', data: { ...OUTPUT, version: 3 } },
          {
            type: 'data-artifact',
            data: { ...OUTPUT, artifactId: '__proto__', version: 1 },
          },
        ],
      },
      { parts: undefined },
    ])

    expect(versions.art_1).toEqual([1, 3])
    expect(Object.hasOwn(versions, '__proto__')).toBe(true)
  })
})

describe('isOutputCardPart', () => {
  it('covers artifact and document parts only', () => {
    expect(isOutputCardPart({ type: 'data-document' })).toBe(true)
    expect(isOutputCardPart({ type: 'tool-create_document' })).toBe(true)
    expect(isOutputCardPart({ type: 'tool-create_artifact' })).toBe(true)
    expect(isOutputCardPart({ type: 'text', text: 'x' })).toBe(false)
    expect(isOutputCardPart(null)).toBe(false)
  })

  it('covers a finished created Google file only', () => {
    const part = {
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

    expect(isGoogleCreatedFilePart(part)).toBe(true)
    expect(isOutputCardPart(part)).toBe(true)
    expect(isOutputCardPart({ ...part, state: 'approval-requested' }))
      .toBe(false)
    expect(isOutputCardPart({ ...part, output: { references: [] } }))
      .toBe(false)
    expect(isGoogleCreatedFilePart({ type: 'tool-google__drive_create_folder' }))
      .toBe(false)
  })

  it('keeps the key of the text before a create call when it settles', () => {
    const preamble = { type: 'text', text: 'I will create it.' }
    const pending = {
      type: 'tool-google__drive_create_file',
      toolCallId: 'call_1',
      state: 'approval-requested',
      input: { name: 'Plan', kind: 'text', content: 'x' },
    }
    const settled = {
      ...pending,
      state: 'output-available',
      output: {
        references: [{
          id: 'abcdefghij1234567890',
          kind: 'file',
          title: 'Plan',
        }],
      },
    }

    expect(getRenderedPartKeys([preamble, pending]))
      .toEqual(['part-0', 'part-1'])
    expect(getRenderedPartKeys([preamble, settled]))
      .toEqual(['part-0', 'card-1'])
  })

  it('orders a created Google file card after the text', () => {
    const file = {
      type: 'tool-google__drive_create_file',
      toolCallId: 'call_1',
      state: 'output-available',
      input: { name: 'Plan', kind: 'text', content: 'x' },
      output: {
        references: [{
          id: 'abcdefghij1234567890',
          kind: 'file',
          title: 'Plan',
        }],
      },
    }
    const answer = { type: 'text', text: 'Done.' }

    expect(orderOutputCardPartsLast([file, answer])).toEqual([answer, file])
    expect(getRenderedPartKeys([file, answer])).toEqual(['part-0', 'card-0'])
  })
})

describe('orderOutputCardPartsLast', () => {
  const reasoning = { type: 'reasoning', text: 'thinking' }
  const firstText = { type: 'text', text: 'one' }
  const secondText = { type: 'text', text: 'two' }
  const firstArtifact = { type: 'data-artifact', data: OUTPUT }
  const secondArtifact = { type: 'tool-update_artifact' }

  it('moves artifact parts after the text and keeps their order', () => {
    const parts = [
      reasoning,
      firstArtifact,
      firstText,
      secondArtifact,
      secondText,
    ]

    expect(orderOutputCardPartsLast(parts)).toEqual([
      reasoning,
      firstText,
      secondText,
      firstArtifact,
      secondArtifact,
    ])
  })

  it('puts documents after the text and keeps card production order', () => {
    const documentData = { type: 'data-document', data: {} }
    const documentTool = { type: 'tool-create_document', state: 'input-streaming' }

    expect(orderOutputCardPartsLast([
      reasoning,
      documentTool,
      firstArtifact,
      firstText,
      documentData,
      secondText,
    ])).toEqual([
      reasoning,
      firstText,
      secondText,
      documentTool,
      firstArtifact,
      documentData,
    ])
  })

  it('keeps text part positions stable while text streams in', () => {
    const streaming = orderOutputCardPartsLast([reasoning, firstArtifact])
    const finished = orderOutputCardPartsLast([
      reasoning,
      firstArtifact,
      firstText,
    ])

    expect(streaming).toEqual([reasoning, firstArtifact])
    expect(finished.indexOf(firstText)).toBe(1)
    expect(finished.at(-1)).toBe(firstArtifact)
  })

  it('returns a new array and leaves the stored parts untouched', () => {
    const parts = [firstArtifact, firstText]
    const ordered = orderOutputCardPartsLast(parts)

    expect(ordered).not.toBe(parts)
    expect(parts).toEqual([firstArtifact, firstText])
    expect(orderOutputCardPartsLast([])).toEqual([])
  })
})

describe('getRenderedPartKeys', () => {
  const reasoning = { type: 'reasoning', text: 'thinking' }
  const text = { type: 'text', text: 'one' }
  const artifact = { type: 'tool-create_artifact' }

  it('keys card parts by their stored position, others by rendered position', () => {
    expect(getRenderedPartKeys([reasoning, artifact, text]))
      .toEqual(['part-0', 'part-1', 'card-1'])
  })

  it('keeps the card key when the first text arrives', () => {
    const beforeText = getRenderedPartKeys([reasoning, artifact])
    const afterText = getRenderedPartKeys([reasoning, artifact, text])

    expect(beforeText).toEqual(['part-0', 'card-1'])
    expect(afterText.at(-1)).toBe(beforeText.at(-1))
    expect(new Set(afterText).size).toBe(afterText.length)
  })

  it('keys document parts like artifacts so a streaming card keeps its key', () => {
    const documentTool = { type: 'tool-create_document' }
    const beforeText = getRenderedPartKeys([reasoning, documentTool])
    const afterText = getRenderedPartKeys([reasoning, documentTool, text])

    expect(beforeText).toEqual(['part-0', 'card-1'])
    expect(afterText).toEqual(['part-0', 'part-1', 'card-1'])
  })

  it('gives every card its own key', () => {
    expect(getRenderedPartKeys([artifact, text, artifact]))
      .toEqual(['part-0', 'card-0', 'card-2'])
    expect(getRenderedPartKeys([])).toEqual([])
  })
})
