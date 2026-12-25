import type { LanguageModelV4, LanguageModelV4StreamPart } from '@ai-sdk/provider'
import type { ResearchModel } from '~~/server/utils/research/custom/model'
import type {
  ResearchSearchClient,
} from '~~/server/utils/research/custom/search-provider'
import {
  RESEARCH_MAX_PARALLEL_REQUESTS,
} from '~~/server/utils/research/custom/limiter'

const MOCK_DELAY_MS = 400

const MOCK_USAGE = {
  inputTokens: {
    total: 1200,
    noCache: 1200,
    cacheRead: undefined,
    cacheWrite: undefined,
  },
  outputTokens: { total: 300, text: 300, reasoning: undefined },
}

const MOCK_PLAN = JSON.stringify({
  title: 'Mock research report',
  parts: [
    { title: 'Background', questions: ['What is known about the topic?'] },
    { title: 'Comparison', questions: ['How do the options compare?'] },
    { title: 'Open questions', questions: ['What is still unclear?'] },
  ],
})

const MOCK_NOTES = [
  '- The first mock fact comes from one source [S1].',
  '- Two sources agree on the second mock fact [S1, S2].',
].join('\n')

const MOCK_REPORT = [
  '# Mock research report',
  '',
  'This report comes from the research mock, not from a model [1].',
  '',
  '## Background',
  '',
  'Two mock sources agree on this fact [1][2].',
  '',
  '## Open questions',
  '',
  'Nothing is known about the rest of the topic [3].',
].join('\n')

/** What a provider sends when it runs the search inside the answer. */
function toNativeSearchParts(
  toolName: string,
  query: string,
): LanguageModelV4StreamPart[] {
  const results = [1, 2].map((number) => {
    return {
      type: 'web_search_result',
      url: `https://example.com/${encodeURIComponent(query)}/${number}`,
      title: `Mock source ${number}`,
      pageAge: null,
      encryptedContent: '',
    }
  })

  return [
    {
      type: 'tool-call',
      toolCallId: 'mock-native-search',
      toolName,
      input: JSON.stringify({ query }),
      providerExecuted: true,
    },
    {
      type: 'tool-result',
      toolCallId: 'mock-native-search',
      toolName,
      result: results,
    },
    { type: 'text-start', id: 'text' },
    {
      type: 'text-delta',
      id: 'text',
      delta: '- Two sources agree on the mock fact.',
    },
    {
      type: 'text-end',
      id: 'text',
      providerMetadata: {
        anthropic: { citations: results.map(({ url }) => ({ url })) },
      },
    },
    {
      type: 'finish',
      finishReason: { unified: 'stop', raw: undefined },
      usage: MOCK_USAGE,
    },
  ]
}

function wait(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, MOCK_DELAY_MS)
  })
}

function toTextParts(text: string): LanguageModelV4StreamPart[] {
  return [
    { type: 'text-start', id: 'text' },
    { type: 'text-delta', id: 'text', delta: text },
    { type: 'text-end', id: 'text' },
    {
      type: 'finish',
      finishReason: { unified: 'stop', raw: undefined },
      usage: MOCK_USAGE,
    },
  ]
}

function toSearchParts(
  toolName: string,
  query: string,
): LanguageModelV4StreamPart[] {
  return [
    {
      type: 'tool-call',
      toolCallId: 'mock-search',
      toolName,
      input: JSON.stringify({ query }),
    },
    {
      type: 'finish',
      finishReason: { unified: 'tool-calls', raw: undefined },
      usage: MOCK_USAGE,
    },
  ]
}

/** Answers like a model would, so a mock run goes through every real step. */
export function createMockResearchModel(): ResearchModel {
  const model: LanguageModelV4 = {
    specificationVersion: 'v4',
    provider: 'mock',
    modelId: 'mock-research',
    supportedUrls: {},
    doGenerate: async () => {
      throw new Error('The research mock only streams')
    },
    doStream: async ({ prompt, tools }) => {
      await wait()

      const instructions = JSON.stringify(prompt[0]?.content ?? '')
      const searchTool = tools?.find((tool) => {
        return tool.name.startsWith('web_search')
      })
      const hasSearched = prompt.some(message => message.role === 'tool')
      const part = /Part: ([\w ]+)/.exec(JSON.stringify(prompt))?.[1]
      const query = `Mock ${part ?? 'topic'}`
      const answer = instructions.includes('You plan web research')
        ? MOCK_PLAN
        : instructions.includes('You write the final report')
          ? MOCK_REPORT
          : MOCK_NOTES
      const parts = searchTool?.type === 'provider'
        ? toNativeSearchParts(searchTool.name, query)
        : searchTool && !hasSearched
          ? toSearchParts(searchTool.name, query)
          : toTextParts(answer)

      return {
        stream: new ReadableStream<LanguageModelV4StreamPart>({
          start: (controller) => {
            controller.enqueue({ type: 'stream-start', warnings: [] })
            parts.forEach(part => controller.enqueue(part))
            controller.close()
          },
        }),
      }
    },
  }

  return {
    model,
    reasoning: undefined,
    reasoningLevel: 'off',
    providerOptions: {} as ResearchModel['providerOptions'],
    outputLimit: 8000,
  }
}

export function createMockResearchSearchClient(
  provider: ResearchSearchClient['provider'],
): ResearchSearchClient {
  return {
    provider,
    maxParallelRequests: RESEARCH_MAX_PARALLEL_REQUESTS,
    search: async ({ query, resultCount }) => {
      await wait()

      const path = encodeURIComponent(query)

      return {
        costUsd: 0,
        results: Array.from({ length: resultCount }, (_value, index) => {
          return {
            title: `Mock source ${index + 1}`,
            url: `https://example.com/${path}/${index + 1}`,
            snippet: `Mock extract ${index + 1}`,
          }
        }),
      }
    },
    readPage: provider !== 'exa'
      ? null
      : async ({ title, url }) => {
        await wait()

        return { title, text: `Mock text of ${url}`, costUsd: 0 }
      },
  }
}
