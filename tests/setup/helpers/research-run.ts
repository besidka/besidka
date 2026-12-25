import { MockLanguageModelV4 } from 'ai/test'
import { simulateReadableStream } from 'ai'
import type { ResearchPreset } from '#shared/types/research-custom.d'
import { getResearchCaps } from '#shared/utils/research-custom'
import type {
  ResearchEvidenceBucket,
} from '~~/server/utils/research/custom/evidence'
import type { ResearchModel } from '~~/server/utils/research/custom/model'
import type {
  ResearchSearchClient,
} from '~~/server/utils/research/custom/search-provider'
import type { CustomResearchJob } from '~~/server/utils/research/custom/types.d'

export const RESEARCH_REQUEST_TOKENS = { input: 1000, output: 100 }

export interface ScriptedToolCall {
  name: string
  input: Record<string, unknown>
}

export type ScriptedAnswer
  = | string
    | { text: string, finishReason: 'length' }
    | { calls: ScriptedToolCall[] }
    | { native: ScriptedNativePart[] }
    | { error: Error }

/** What a provider sends when it runs the searches inside one answer. */
export type ScriptedNativePart
  = | { query: string, pages: ScriptedNativePage[] }
    | { query: string, errorCode: string }
    | { text: string, cites?: string[] }

export interface ScriptedNativePage {
  url: string
  title?: string
  pageAge?: string
}

function toNativeChunks(part: ScriptedNativePart, id: string) {
  if ('text' in part) {
    return [
      { type: 'text-start' as const, id },
      { type: 'text-delta' as const, id, delta: part.text },
      {
        type: 'text-end' as const,
        id,
        ...(part.cites
          ? {
            providerMetadata: {
              anthropic: {
                citations: part.cites.map((url) => {
                  return { type: 'web_search_result_location', url }
                }),
              },
            },
          }
          : {}),
      },
    ]
  }

  const isError = 'errorCode' in part

  return [
    {
      type: 'tool-call' as const,
      toolCallId: id,
      toolName: 'web_search',
      input: JSON.stringify({ query: part.query }),
      providerExecuted: true,
    },
    {
      type: 'tool-result' as const,
      toolCallId: id,
      toolName: 'web_search',
      isError,
      result: isError
        ? {
          type: 'web_search_tool_result_error',
          errorCode: part.errorCode,
        }
        : part.pages.map((page) => {
          return {
            type: 'web_search_result',
            url: page.url,
            title: page.title ?? null,
            pageAge: page.pageAge ?? null,
            encryptedContent: 'encrypted',
          }
        }),
    },
  ]
}

export interface ScriptedRequest {
  /** Everything that the model reads, in one string. */
  prompt: string
  toolNames: string[]
  hasToolResults: boolean
}

function toStream(
  answer: Exclude<ScriptedAnswer, { error: Error }>,
  id: number,
) {
  const usage = {
    inputTokens: {
      total: RESEARCH_REQUEST_TOKENS.input,
      noCache: RESEARCH_REQUEST_TOKENS.input,
      cacheRead: undefined,
      cacheWrite: undefined,
    },
    outputTokens: {
      total: RESEARCH_REQUEST_TOKENS.output,
      text: RESEARCH_REQUEST_TOKENS.output,
      reasoning: undefined,
    },
  }

  if (typeof answer === 'object' && 'calls' in answer) {
    return [
      ...answer.calls.map((call, index) => {
        return {
          type: 'tool-call' as const,
          toolCallId: `call-${id}-${index}`,
          toolName: call.name,
          input: JSON.stringify(call.input),
        }
      }),
      {
        type: 'finish' as const,
        finishReason: { unified: 'tool-calls' as const, raw: undefined },
        usage,
      },
    ]
  }

  if (typeof answer === 'object' && 'native' in answer) {
    return [
      ...answer.native.flatMap((part, index) => {
        return toNativeChunks(part, `native-${id}-${index}`)
      }),
      {
        type: 'finish' as const,
        finishReason: { unified: 'stop' as const, raw: undefined },
        usage,
      },
    ]
  }

  const text = typeof answer === 'string' ? answer : answer.text
  const unified = typeof answer === 'string' ? 'stop' : answer.finishReason

  return [
    { type: 'text-start' as const, id: 'text' },
    { type: 'text-delta' as const, id: 'text', delta: text },
    { type: 'text-end' as const, id: 'text' },
    {
      type: 'finish' as const,
      finishReason: { unified, raw: undefined },
      usage,
    },
  ]
}

/** A model that answers each request with what `answer` returns for it. */
export function createScriptedResearchModel(
  answer: (request: ScriptedRequest) => ScriptedAnswer,
): {
  model: ResearchModel
  requests: ScriptedRequest[]
  /** The most that each request let the model write. */
  limits: Array<number | undefined>
} {
  const requests: ScriptedRequest[] = []
  const limits: Array<number | undefined> = []
  const model = new MockLanguageModelV4({
    doStream: async (options) => {
      const request: ScriptedRequest = {
        prompt: JSON.stringify(options.prompt),
        toolNames: (options.tools ?? []).map(tool => tool.name),
        hasToolResults: options.prompt.some(part => part.role === 'tool'),
      }

      requests.push(request)
      limits.push(options.maxOutputTokens)

      const reply = answer(request)

      if (typeof reply === 'object' && 'error' in reply) {
        throw reply.error
      }

      return {
        stream: simulateReadableStream({
          chunks: toStream(reply, requests.length) as never[],
        }),
      }
    },
  })

  return {
    model: {
      model,
      reasoning: undefined,
      reasoningLevel: 'off',
      providerOptions: {},
      outputLimit: 64_000,
    },
    requests,
    limits,
  }
}

export function createMemoryBucket(): {
  bucket: ResearchEvidenceBucket
  objects: Map<string, string>
} {
  const objects = new Map<string, string>()
  const bucket = {
    put: async (key: string, value: string) => {
      objects.set(key, value)
    },
    get: async (key: string) => {
      const value = objects.get(key)

      return value === undefined
        ? null
        : { json: async () => JSON.parse(value) }
    },
    list: async ({ prefix }: { prefix: string }) => {
      return {
        objects: [...objects.keys()]
          .filter(key => key.startsWith(prefix))
          .map(key => ({ key })),
        truncated: false,
      }
    },
    delete: async (keys: string[]) => {
      keys.forEach(key => objects.delete(key))
    },
  }

  return { bucket: bucket as unknown as ResearchEvidenceBucket, objects }
}

/** Returns new pages for every query and records what it was asked for. */
export function createFakeSearchClient(
  provider: 'exa' | 'brave' = 'exa',
): ResearchSearchClient & {
  queries: string[]
  pages: string[]
  getMaxParallel: () => number
} {
  const queries: string[] = []
  const pages: string[] = []
  let running = 0
  let maxParallel = 0

  async function track<Result>(task: () => Result): Promise<Result> {
    running += 1
    maxParallel = Math.max(maxParallel, running)

    await new Promise(resolve => setTimeout(resolve, 1))

    running -= 1

    return task()
  }

  return {
    provider,
    maxParallelRequests: 4,
    queries,
    pages,
    getMaxParallel: () => maxParallel,
    search: async ({ query, resultCount }) => {
      return await track(() => {
        queries.push(query)

        const slug = encodeURIComponent(query)

        return {
          provider,
          costUsd: 0.007,
          results: Array.from({ length: resultCount }, (_value, index) => {
            return {
              title: `${query} ${index + 1}`,
              url: `https://example.com/${slug}/${index + 1}`,
              snippet: `Extract ${index + 1} about ${query}`,
            }
          }),
        }
      })
    },
    readPage: provider === 'brave'
      ? null
      : async ({ url, title }) => {
        return await track(() => {
          pages.push(url)

          return { title, text: `Full text of ${url}`, costUsd: 0.001 }
        })
      },
  }
}

export function createResearchJob(
  changes: Partial<CustomResearchJob> & { preset?: ResearchPreset } = {},
): CustomResearchJob {
  const { preset = 'quick', ...job } = changes
  const searchProvider = changes.searchProvider ?? 'exa'

  return {
    id: 'pub-1',
    userId: 1,
    selection: {
      providerId: null,
      gatewayId: 'openrouter',
      modelId: 'test/model',
    },
    searchProvider,
    budget: {
      preset,
      caps: getResearchCaps(preset, searchProvider),
      pricePerMillion: { input: 1, output: 5 },
      searchLevel: 'auto',
      estimate: {
        lowUsd: 0.1,
        highUsd: 0.5,
        searchUsd: 0.1,
        inputTokens: { low: 1, high: 2 },
        outputTokens: { low: 1, high: 2 },
      },
    },
    costCapUsd: 1,
    startedAt: Date.now(),
    stopRequested: false,
    ...job,
  }
}
