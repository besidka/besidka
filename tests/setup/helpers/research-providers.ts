export interface CapturedProviderRequest {
  url: string
  authorization: string | null
  body: Record<string, unknown>
}

/** A `fetch` that answers every request with the events of a provider. */
export function createProviderFetch(events: object[]) {
  const requests: CapturedProviderRequest[] = []
  const fetch = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    requests.push({
      url: String(input instanceof Request ? input.url : input),
      authorization: new Headers(init?.headers).get('authorization'),
      body: JSON.parse(String(init?.body)),
    })

    return new Response(
      events.map(event => `data: ${JSON.stringify(event)}\n\n`).join(''),
      { headers: { 'content-type': 'text/event-stream' } },
    )
  }

  return { fetch, requests }
}

export interface ResponsesAction {
  type: 'search' | 'open_page' | 'find_in_page'
  query?: string
  queries?: string[]
  url?: string
  pattern?: string
  sources?: Array<{ type: 'url', url: string }>
}

export type ResponsesItem
  = | { action: ResponsesAction, status?: string }
    | { text: string, citations?: Array<{ url: string, title: string }> }

/**
 * The events of a Responses API, as OpenAI, xAI and Alibaba stream them. Only
 * the fields that the packages read are here.
 */
export function toResponsesEvents(
  model: string,
  items: ResponsesItem[],
): object[] {
  const response = {
    id: 'resp_1',
    object: 'response',
    created_at: 1_796_000_000,
    model,
    output: [],
  }

  return [
    { type: 'response.created', response },
    ...items.flatMap((item, index) => {
      if ('action' in item) {
        const call = { type: 'web_search_call', id: `ws_${index}` }

        return [
          {
            type: 'response.output_item.added',
            output_index: index,
            item: { ...call, status: 'in_progress' },
          },
          {
            type: 'response.output_item.done',
            output_index: index,
            item: {
              ...call,
              status: item.status ?? 'completed',
              action: item.action,
            },
          },
        ]
      }

      const id = `msg_${index}`

      return [
        {
          type: 'response.output_item.added',
          output_index: index,
          item: {
            type: 'message',
            id,
            role: 'assistant',
            status: 'in_progress',
            content: [],
          },
        },
        {
          type: 'response.output_text.delta',
          item_id: id,
          output_index: index,
          content_index: 0,
          delta: item.text,
        },
        ...(item.citations ?? []).map((citation, annotationIndex) => {
          return {
            type: 'response.output_text.annotation.added',
            item_id: id,
            output_index: index,
            content_index: 0,
            annotation_index: annotationIndex,
            annotation: {
              type: 'url_citation',
              start_index: 0,
              end_index: 1,
              ...citation,
            },
          }
        }),
        {
          type: 'response.output_item.done',
          output_index: index,
          item: {
            type: 'message',
            id,
            role: 'assistant',
            status: 'completed',
            content: [],
          },
        },
      ]
    }),
    {
      type: 'response.completed',
      response: {
        ...response,
        status: 'completed',
        usage: { input_tokens: 1000, output_tokens: 100, total_tokens: 1100 },
      },
    },
  ]
}

export interface GroundingFixture {
  queries: string[]
  pages: Array<{ uri: string, title: string }>
  supports: Array<{ text: string, endIndex?: number, pages: number[] }>
}

/** The events of Gemini, which sends the grounding with the last of them. */
export function toGeminiEvents(
  texts: string[],
  grounding: GroundingFixture | null,
): object[] {
  return texts.map((text, index) => {
    const isLast = index === texts.length - 1

    return {
      candidates: [{
        index: 0,
        content: { role: 'model', parts: [{ text }] },
        ...(isLast ? { finishReason: 'STOP' } : {}),
        ...(isLast && grounding
          ? {
            groundingMetadata: {
              webSearchQueries: grounding.queries,
              groundingChunks: grounding.pages.map(web => ({ web })),
              groundingSupports: grounding.supports.map((support) => {
                return {
                  segment: {
                    text: support.text,
                    endIndex: support.endIndex,
                  },
                  groundingChunkIndices: support.pages,
                }
              }),
            },
          }
          : {}),
      }],
      ...(isLast
        ? {
          usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 100 },
        }
        : {}),
    }
  })
}
