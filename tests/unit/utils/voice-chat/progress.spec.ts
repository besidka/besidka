import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'
import { describeVoiceProgress } from '~/utils/voice-chat/progress'

function describeParts(...parts: Record<string, unknown>[]) {
  return describeVoiceProgress([
    { id: 'old', role: 'assistant', parts: [tool('generate_image')] },
    { id: 'question', role: 'user', parts: [{ type: 'text', text: 'Hi' }] },
    { id: 'reply', role: 'assistant', parts },
  ] as unknown as UIMessage[])
}

function tool(name: string, part: Record<string, unknown> = {}) {
  return {
    type: `tool-${name}`,
    toolCallId: name,
    state: 'output-available',
    ...part,
  }
}

const RUNNING = { state: 'input-available' }

describe('describeVoiceProgress', () => {
  it('thinks before the first step and looks only at this reply', () => {
    expect(describeParts()).toEqual({ step: 'thinking', facts: [] })
  })

  it('counts searches and the pages of all search providers once', () => {
    const page = (id: number) => ({ url: `https://example.com/${id}` })

    expect(describeParts(
      { type: 'reasoning', text: 'Hm' },
      tool('web_search_brave', { output: { results: [page(1), page(2)] } }),
      tool('web_search', { output: [page(2), page(3)] }),
      tool('web_search', { output: { sources: [page(4)] } }),
      { type: 'source-url', ...page(4) },
      { type: 'source-url', ...page(5) },
      tool('web_search_exa', RUNNING),
    )).toEqual({
      step: 'searching the web',
      facts: ['web searches: 3', 'web pages in the search results: 5'],
    })
  })

  it('tells opened pages from searches', () => {
    const step = (type: string) => tool('web_search_preview', {
      output: { action: { type, url: 'https://example.com' } },
    })

    expect(describeParts(
      step('search'),
      step('openPage'),
      step('findInPage'),
      step('search'),
      tool('web_search', { output: [] }),
    ).facts).toEqual(['web searches: 3', 'web pages read: 1'])
  })

  it.each([
    ['slides', [{}, {}, {}], '3 slides of it written'],
    ['sheets', [{}], '1 sheets of it written'],
    ['blocks', [{ text: 'one two' }], 'about 2 words of it written'],
    [
      'blocks',
      [{ items: ['word '.repeat(1_300)] }],
      'about 3 pages of it written',
    ],
  ])('tells how much of a document is written: %s', (key, items, fact) => {
    expect(describeParts(tool('create_document', {
      state: 'input-streaming',
      input: { title: 'Budget of the family', [key]: items },
    }))).toEqual({ step: 'writing a document', facts: [fact] })
  })

  it('counts the lines of an artifact and the finished ones', () => {
    expect(describeParts(
      tool('create_artifact'),
      tool('update_artifact', {
        ...RUNNING,
        input: { content: '<p>\none\n</p>' },
      }),
    ).facts).toEqual([
      'pages or drawings built: 1',
      '3 lines of it written',
    ])
  })

  it.each([
    ['google__calendar_list_events', 'working with the calendar'],
    ['google__gmail_search', 'working with the mail'],
    ['google__drive_search', 'working with files in Google Drive'],
    ['mcp__c1__secret_project_search', 'using a connected app'],
    ['memory_read', 'working with the saved memory of the user'],
    ['generate_image', 'making an image'],
    ['code_execution', 'running code'],
    ['something_new', 'using a tool'],
  ])('names the kind of %s and nothing of its content', (name, step) => {
    expect(describeParts(tool(name, {
      ...RUNNING,
      input: { query: 'my private question', content: 'my\nsecret' },
    }))).toEqual({ step, facts: [] })
  })

  it('takes a preliminary result for a running step', () => {
    expect(describeParts(tool('generate_image', { preliminary: true })))
      .toEqual({ step: 'making an image', facts: [] })
  })

  it('writes the answer once the text has started', () => {
    expect(describeParts(
      tool('code_execution'),
      { type: 'text', text: '```js' },
    )).toEqual({ step: 'writing the answer', facts: ['code runs: 1'] })
  })
})
