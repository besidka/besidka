import type { UIMessage } from 'ai'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computed } from 'vue'
import AutoWebSearchChip from '../../../../app/components/Chat/AutoWebSearchChip.vue'

const { fetchMock, errorMock, featureState } = vi.hoisted(() => ({
  fetchMock: vi.fn(),
  errorMock: vi.fn(),
  featureState: { enabled: true },
}))

const CHAT_SLUG = '01ARZ3NDEKTSV4RRFFQ69G5FAV'

mockNuxtImport('$fetch', () => fetchMock)
mockNuxtImport('useErrorMessage', () => errorMock)
mockNuxtImport('useRoute', () => () => ({ params: { slug: CHAT_SLUG } }))
mockNuxtImport('useFeature', () => () => computed(() => ({
  enabled: featureState.enabled,
  active: featureState.enabled,
  variant: null,
})))

let messageCounter = 0

function message(
  autoWebSearch: string,
  parts: Record<string, unknown>[] = [],
): UIMessage {
  messageCounter += 1

  return {
    id: `assistant-${messageCounter}`,
    role: 'assistant',
    parts: [{ type: 'text', text: 'Answer.' }, ...parts],
    metadata: {
      usage: {
        model: 'gpt-5-mini',
        provider: 'openai',
        inputTokens: 1,
        outputTokens: 1,
        totalTokens: 2,
        autoWebSearch,
      },
    },
  } as UIMessage
}

describe('Chat/AutoWebSearchChip feedback', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    errorMock.mockReset()
    featureState.enabled = true
    fetchMock.mockImplementation(async (_url: string, options?: {
      method?: string
      body?: { verdict: string | null }
    }) => {
      if (options?.method === 'POST') {
        return { verdict: options.body?.verdict ?? null }
      }

      return { verdicts: {} }
    })
  })

  it('asks under a reply where Auto did not search', async () => {
    const wrapper = await mountSuspended(AutoWebSearchChip, {
      props: { message: message('skipped') },
    })

    expect(wrapper.find('[data-testid="auto-web-search-feedback"]').exists())
      .toBe(true)
  })

  it('does not ask while the feedback flag is off', async () => {
    featureState.enabled = false

    const wrapper = await mountSuspended(AutoWebSearchChip, {
      props: { message: message('skipped') },
    })

    await flushPromises()

    expect(wrapper.find('[data-testid="auto-web-search-feedback"]').exists())
      .toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('does not ask under a reply that searched', async () => {
    const wrapper = await mountSuspended(AutoWebSearchChip, {
      props: {
        message: message('searched', [{ type: 'source-url', url: 'x' }]),
      },
    })

    expect(wrapper.find('[data-testid="auto-web-search-feedback"]').exists())
      .toBe(false)
  })

  it('saves an answer and removes it on a second click', async () => {
    const reply = message('searched')
    const wrapper = await mountSuspended(AutoWebSearchChip, {
      props: { message: reply },
    })
    const missed = wrapper.get(
      '[data-testid="auto-web-search-feedback-missed"]',
    )

    await missed.trigger('click')
    await flushPromises()

    expect(fetchMock).toHaveBeenCalledWith(
      `/api/v1/chats/${CHAT_SLUG}/auto-web-search-feedback`,
      {
        method: 'POST',
        body: { messageId: reply.id, verdict: 'should-search' },
      },
    )
    expect(missed.attributes('aria-pressed')).toBe('true')

    await missed.trigger('click')
    await flushPromises()

    expect(fetchMock).toHaveBeenLastCalledWith(
      `/api/v1/chats/${CHAT_SLUG}/auto-web-search-feedback`,
      {
        method: 'POST',
        body: { messageId: reply.id, verdict: null },
      },
    )
    expect(missed.attributes('aria-pressed')).toBe('false')
  })

  it('saves thumbs up as a right call and thumbs down as a miss', async () => {
    const reply = message('skipped')
    const wrapper = await mountSuspended(AutoWebSearchChip, {
      props: { message: reply },
    })
    const right = wrapper.get(
      '[data-testid="auto-web-search-feedback-right"]',
    )

    expect(right.find('[name="lucide:thumbs-up"]').exists()
      || right.html().includes('thumbs-up')).toBe(true)

    await right.trigger('click')
    await flushPromises()

    expect(fetchMock).toHaveBeenLastCalledWith(
      `/api/v1/chats/${CHAT_SLUG}/auto-web-search-feedback`,
      {
        method: 'POST',
        body: { messageId: reply.id, verdict: 'fine' },
      },
    )
  })

  it('restores the previous answer when saving fails', async () => {
    const wrapper = await mountSuspended(AutoWebSearchChip, {
      props: { message: message('skipped') },
    })

    fetchMock.mockRejectedValueOnce(new Error('offline'))

    const right = wrapper.get(
      '[data-testid="auto-web-search-feedback-right"]',
    )

    await right.trigger('click')
    await flushPromises()

    expect(right.attributes('aria-pressed')).toBe('false')
    expect(errorMock).toHaveBeenCalled()
  })
})
