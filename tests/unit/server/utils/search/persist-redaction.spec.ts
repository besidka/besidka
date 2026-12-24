import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'
import {
  SEARCH_TEXT_UNAVAILABLE_NOTE,
  holdsSearchResultText,
  redactSearchToolPartsForPersistence,
  toSearchTextUnavailableOutput,
} from '~~/server/utils/search/persist-redaction'

const PAGE_TEXT = 'Text of the page.'

function redact(parts: unknown[]): any[] {
  return redactSearchToolPartsForPersistence(parts as UIMessage['parts'])
}

function searchPart(provider: 'brave' | 'exa', overrides = {}) {
  return {
    type: `tool-web_search_${provider}`,
    toolCallId: `call-${provider}`,
    state: 'output-available',
    input: { query: 'besidka', freshness: 'week' },
    output: {
      provider,
      results: [
        {
          title: 'First',
          url: 'https://example.com/1',
          snippet: PAGE_TEXT,
          publishedDate: '2026-12-01',
        },
        { title: 'Second', url: 'https://example.com/2', snippet: '' },
      ],
      costDollars: 0.007,
      notice: '1 search result was withheld as a possible prompt injection.',
    },
    ...overrides,
  }
}

describe('redactSearchToolPartsForPersistence', () => {
  it.each(['brave', 'exa'] as const)(
    'keeps only the title, link and date of %s results',
    (provider) => {
      const [part] = redact([searchPart(provider)])

      expect(part).toEqual({
        ...searchPart(provider),
        output: {
          provider,
          results: [
            {
              title: 'First',
              url: 'https://example.com/1',
              publishedDate: '2026-12-01',
            },
            { title: 'Second', url: 'https://example.com/2' },
          ],
          costDollars: 0.007,
          notice: '1 search result was withheld as a possible prompt '
            + 'injection.',
        },
      })
    },
  )

  it('drops page text under a field it does not know', () => {
    const [part] = redact([searchPart('exa', {
      output: {
        provider: 'exa',
        context: PAGE_TEXT,
        results: [{ title: 'A', url: 'https://a.test', text: PAGE_TEXT }],
      },
    })])

    expect(JSON.stringify(part)).not.toContain(PAGE_TEXT)
  })

  it('covers the dynamic tool form', () => {
    const [part] = redact([{
      ...searchPart('brave'),
      type: 'dynamic-tool',
      toolName: 'web_search_brave',
    }])

    expect(JSON.stringify(part)).not.toContain(PAGE_TEXT)
  })

  it('leaves every other part untouched, in the same order', () => {
    const others = [
      { type: 'text', text: PAGE_TEXT },
      {
        type: 'tool-web_search',
        toolCallId: 'call-native',
        state: 'output-available',
        output: { provider: 'deepseek', results: [{ snippet: PAGE_TEXT }] },
      },
      {
        type: 'dynamic-tool',
        toolName: 'mcp__brave__web_search_brave',
        toolCallId: 'call-mcp',
        state: 'output-available',
        output: PAGE_TEXT,
      },
      { type: 'tool-web_search_brave', toolCallId: 'c', state: 'output-error',
        errorText: 'Brave Search failed.' },
    ]
    const result = redact([others[0], searchPart('brave'), ...others.slice(1)])

    expect(result[0]).toBe(others[0])
    expect(result.slice(2)).toEqual(others.slice(1))
    expect(result).toHaveLength(5)
  })

  it('is idempotent and never changes its input', () => {
    const input = [searchPart('brave'), searchPart('exa')]
    const before = structuredClone(input)
    const once = redact(input)

    expect(redact(once)).toEqual(once)
    expect(input).toEqual(before)
  })
})

describe('holdsSearchResultText', () => {
  it('tells a result with text from its stored form', () => {
    const part = searchPart('brave')

    expect(holdsSearchResultText(part)).toBe(true)
    expect(holdsSearchResultText(redact([part])[0])).toBe(false)
    expect(holdsSearchResultText({ ...part, state: 'input-available' }))
      .toBe(false)
  })
})

describe('toSearchTextUnavailableOutput', () => {
  it('keeps the references and the screening notice and says to search '
    + 'again', () => {
    expect(toSearchTextUnavailableOutput({
      provider: 'exa',
      results: [{ title: 'A', url: 'https://a.test', snippet: PAGE_TEXT }],
      notice: 'One withheld.',
    })).toEqual({
      provider: 'exa',
      results: [{ title: 'A', url: 'https://a.test' }],
      notice: `One withheld. ${SEARCH_TEXT_UNAVAILABLE_NOTE}`,
    })
  })

  it('adds no note to a search that found nothing', () => {
    expect(toSearchTextUnavailableOutput({
      provider: 'brave',
      results: [],
    })).toEqual({ provider: 'brave', results: [] })
  })
})
