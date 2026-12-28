import type { UIMessage, UIMessageChunk } from 'ai'
import { readUIMessageStream } from 'ai'
import { describe, expect, it } from 'vitest'
import { describeVoiceReply } from '~/utils/voice-chat/reply'
import { getPersistedEmptyAnswerFailureText } from '#shared/utils/chat-failure-text'
import { getReadAloudText } from '#shared/utils/read-aloud'
import {
  joinSplitAnswerText,
  mergeCutAnswerText,
} from '#shared/utils/split-answer-text'
import { filterPublicParts } from '~~/server/utils/chats/share-public-parts'
import { extractMessageText } from '~~/server/utils/mcp/private/chats'
import { projectMemoryMessageText } from '~~/server/utils/projects/memory'
import { readResearchReport } from '~~/server/utils/research/export/report-content'
import { extractMessageSearchText } from '~~/server/utils/search/text'
import { buildVoiceChatSeed } from '~~/server/utils/voice-chat/seed'

const citations = {
  anthropic: {
    citations: [{
      type: 'web_search_result_location',
      url: 'https://example.com/beef',
    }],
  },
}

function plain(text: string) {
  return { type: 'text', text, state: 'done' }
}

function cited(text: string) {
  return { ...plain(text), providerMetadata: citations }
}

const source = {
  type: 'source-url',
  sourceId: 'source-1',
  url: 'https://example.com/beef',
}
const search = {
  type: 'tool-web_search_preview',
  toolCallId: 'call-1',
  state: 'output-available',
  input: {},
  output: [],
}

/** The shape of a saved Claude answer with web search (BES-851). */
const pieces = [
  plain('Both cuts come from the back.\n\n- **Fat.** '),
  cited('Ribeye has 18-22% fat.'),
  plain(' '),
  cited('The fat sits inside the steak.'),
  plain('\n- **Taste.** Ribeye is richer, striploin has '),
  cited('a more direct taste of beef'),
  plain('.\n- **Texture.** Striploin is '),
  cited('firmer'),
  plain('.'),
]
const answer = 'Both cuts come from the back.\n\n'
  + '- **Fat.** Ribeye has 18-22% fat. The fat sits inside the steak.\n'
  + '- **Taste.** Ribeye is richer, striploin has a more direct taste of '
  + 'beef.\n'
  + '- **Texture.** Striploin is firmer.'

function partsOf(parts: unknown[]): UIMessage['parts'] {
  return parts as UIMessage['parts']
}

function join(parts: unknown[]): unknown[] {
  return joinSplitAnswerText(parts)
}

describe('joinSplitAnswerText', () => {
  it('puts an answer cut around its citations back together', () => {
    expect(join(pieces)).toEqual([
      { type: 'text', text: answer, state: 'done' },
    ])
  })

  it('looks past the sources between two pieces and keeps them', () => {
    expect(join([search, source, pieces[0], pieces[1], source, pieces[2]]))
      .toEqual([
        search,
        source,
        {
          type: 'text',
          text: 'Both cuts come from the back.\n\n- **Fat.** '
            + 'Ribeye has 18-22% fat. ',
          state: 'done',
        },
        source,
      ])
  })

  it.each([
    ['a tool call', search],
    ['reasoning', { type: 'reasoning', text: 'Hm.' }],
    ['a new step', { type: 'step-start' }],
    ['a card', { type: 'data-document', data: {} }],
  ])('keeps the texts around %s apart', (_name, between) => {
    const parts = [plain('I will search.'), between, cited('Found it.')]

    expect(join(parts)).toBe(parts)
  })

  it('keeps texts without citations apart', () => {
    const parts = [
      { type: 'text', text: 'A question' },
      { type: 'text', text: 'A pasted text' },
    ]

    expect(join(parts)).toBe(parts)
  })

  it('keeps the separate messages of OpenAI apart while they arrive', () => {
    const parts = [
      { ...plain('First.'), providerMetadata: { openai: { itemId: 'a' } } },
      {
        type: 'text',
        text: 'Second',
        state: 'streaming',
        providerMetadata: { openai: { itemId: 'b' } },
      },
    ]

    expect(join(parts)).toBe(parts)
  })

  it('never joins an error or a saved failure notice', () => {
    const failed = { type: 'text', text: '', error: { code: 'unknown' } }
    const notice = plain(getPersistedEmptyAnswerFailureText())
    const parts = [cited('One'), failed, cited('Two'), notice, cited('Three')]

    expect(join(parts)).toBe(parts)
  })

  it('does not change the parts it reads', () => {
    const copy = structuredClone(pieces)

    join(pieces)

    expect(pieces).toEqual(copy)
  })

  it('shows one growing text at every moment of the stream', async () => {
    const chunks = [
      { type: 'start', messageId: 'message-1' },
      { type: 'start-step' },
      ...pieces.flatMap((piece, index) => {
        const id = String(index)
        const middle = Math.ceil(piece.text.length / 2)

        return [
          { type: 'text-start', id },
          { type: 'text-delta', id, delta: piece.text.slice(0, middle) },
          { type: 'text-delta', id, delta: piece.text.slice(middle) },
          {
            type: 'text-end',
            id,
            ...('providerMetadata' in piece
              ? { providerMetadata: piece.providerMetadata }
              : {}),
          },
        ]
      }),
      { type: 'finish-step' },
      { type: 'finish' },
    ] as UIMessageChunk[]
    const stream = new ReadableStream<UIMessageChunk>({
      start(controller) {
        for (const chunk of chunks) {
          controller.enqueue(chunk)
        }

        controller.close()
      },
    })
    let last = ''

    for await (const message of readUIMessageStream({ stream })) {
      const texts = joinSplitAnswerText(message.parts)
        .flatMap(part => part.type === 'text' ? [part.text] : [])

      expect(texts.length).toBeLessThanOrEqual(1)
      expect((texts[0] ?? '').startsWith(last)).toBe(true)
      last = texts[0] ?? ''
    }

    expect(last).toBe(answer)
  })
})

describe('mergeCutAnswerText', () => {
  const cut = { type: 'text', text: 'a more dir', state: 'streaming' }

  it('puts a phrase cut before its citations into its own line', () => {
    expect(mergeCutAnswerText([
      cited('Fat.'),
      plain('\n- **Taste.** It has '),
      source,
      cut,
    ])).toEqual([
      cited('Fat.'),
      plain('\n- **Taste.** It has a more dir'),
      source,
    ])
  })

  it('leaves a cut piece after a cited text, which joins it anyway', () => {
    const parts = [plain('It has '), cited('taste'), cut]

    expect(mergeCutAnswerText(parts)).toBe(parts)
  })

  it('never crosses another part and leaves finished texts alone', () => {
    const afterSearch = [plain('I will search.'), search, cut]
    const finished = [plain('One.'), plain('Two.')]
    const onlyCut = [cut]

    expect(mergeCutAnswerText(afterSearch)).toBe(afterSearch)
    expect(mergeCutAnswerText(finished)).toBe(finished)
    expect(mergeCutAnswerText(onlyCut)).toBe(onlyCut)
    expect(mergeCutAnswerText([])).toEqual([])
  })
})

describe('places that reuse a split answer', () => {
  const parts = partsOf(pieces)

  it('a shared chat gets one text, also after a hidden tool call', () => {
    const shared = filterPublicParts([{
      role: 'assistant',
      parts: partsOf([plain('I will search.'), search, source, ...pieces]),
    }])

    expect(shared[0]!.parts).toEqual([
      plain('I will search.'),
      source,
      plain(answer),
    ])
  })

  it('read aloud', () => {
    expect(getReadAloudText(pieces)).toBe(answer)
  })

  it('a voice chat', () => {
    expect(describeVoiceReply({
      messages: [
        { id: '1', role: 'user', parts: [{ type: 'text', text: 'Beef?' }] },
        { id: '2', role: 'assistant', parts },
      ],
      isActive: false,
      hasPendingApproval: false,
      isErrorPart: () => false,
    }).text).toBe(answer)
    expect(buildVoiceChatSeed([{ role: 'assistant', parts }])[0]!.text)
      .toBe(answer)
  })

  it('an exported report', () => {
    expect(readResearchReport(partsOf([
      { type: 'data-research', data: {} },
      ...pieces,
    ]))?.text).toBe(answer)
  })

  it('the MCP server, memory and search', () => {
    expect(extractMessageText(pieces)).toBe(answer)
    expect(projectMemoryMessageText(parts)).toBe(answer)
    expect(extractMessageSearchText(pieces))
      .toContain('a more direct taste of beef.')
  })
})
