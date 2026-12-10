import { describe, expect, it } from 'vitest'
import type { UIMessage } from 'ai'
import { buildModelContextMessages } from '~~/server/utils/files/assistant-files'

describe('buildModelContextMessages', () => {
  it('never sends a built-in command or its report to a model', () => {
    const messages = [
      { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Hi' }] },
      { id: 'a1', role: 'assistant', parts: [{ type: 'text', text: 'Hello' }] },
      {
        id: 'u2',
        role: 'user',
        parts: [
          { type: 'text', text: '7d' },
          { type: 'data-command-invocation', data: { command: 'stats' } },
        ],
      },
      {
        id: 'a2',
        role: 'assistant',
        parts: [
          { type: 'data-command-report', data: { command: 'stats' } },
          { type: 'text', text: '```text\nREPORT\n```' },
        ],
      },
      { id: 'u3', role: 'user', parts: [{ type: 'text', text: 'Next' }] },
    ] as unknown as UIMessage[]

    expect(buildModelContextMessages(messages).messages.map((message) => {
      return message.id
    })).toEqual(['u1', 'a1', 'u3'])
  })

  it('never sends the Google tools withheld note to a model', () => {
    const messages = [
      { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Hi' }] },
      {
        id: 'a1',
        role: 'assistant',
        parts: [
          {
            type: 'data-google-tools-withheld',
            data: { reason: 'model_may_not_receive_google_data' },
          },
          { type: 'text', text: 'Hello' },
        ],
      },
      {
        id: 'a2',
        role: 'assistant',
        parts: [
          {
            type: 'data-google-tools-withheld',
            data: { reason: 'provider_tool_not_removable' },
          },
        ],
      },
    ] as unknown as UIMessage[]
    const sent = buildModelContextMessages(messages).messages

    expect(sent.map(message => message.id)).toEqual(['u1', 'a1'])
    expect(sent[1]!.parts).toEqual([{ type: 'text', text: 'Hello' }])
    expect(JSON.stringify(sent)).not.toContain('withheld')
    expect(JSON.stringify(sent)).not.toContain('model_may_not_receive')
  })
  it('tells a later turn which Run code files were not saved', () => {
    const messages = [
      { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Crop' }] },
      {
        id: 'a1',
        role: 'assistant',
        parts: [
          { type: 'text', text: 'Done' },
          {
            type: 'data-code-execution-files',
            data: {
              savedCount: 20,
              skipped: [
                { filename: 'manual (v2).pdf', reason: 'limit-reached' },
                { filename: 'file', reason: 'download-failed' },
              ],
            },
          },
        ],
      },
      { id: 'u2', role: 'user', parts: [{ type: 'text', text: 'Next' }] },
    ] as unknown as UIMessage[]
    const reply = buildModelContextMessages(messages).messages
      .find(message => message.id === 'a1')

    expect(reply?.parts).toEqual([
      { type: 'text', text: 'Done' },
      {
        type: 'text',
        text: 'Files from Run code that were NOT saved in this reply, so '
          + 'they are not in the user\'s library: manual v2 .pdf (the '
          + 'reply reached its file limit), file (download failed)',
      },
    ])
  })

  it('adds no line when every Run code file was saved', () => {
    const messages = [
      {
        id: 'a1',
        role: 'assistant',
        parts: [
          { type: 'text', text: 'Done' },
          {
            type: 'data-code-execution-files',
            data: { savedCount: 2, skipped: [] },
          },
        ],
      },
    ] as unknown as UIMessage[]

    expect(buildModelContextMessages(messages).messages[0]?.parts).toEqual([
      { type: 'text', text: 'Done' },
    ])
  })
})
