import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import type { UIMessage } from 'ai'
import { reactive } from 'vue'
import type { ResearchJobView } from '#shared/types/research.d'
import { useChatResearch } from '../../../app/composables/chat-research'

function createJob(
  overrides: Partial<ResearchJobView> = {},
): ResearchJobView {
  return {
    publicId: 'job-1',
    status: 'pending',
    provider: 'google',
    level: 'quick',
    modelId: 'deep-research-preview-04-2026',
    startedAt: Date.now(),
    error: null,
    resultMessageId: null,
    userMessageId: 'user-msg-1',
    answers: null,
    ...overrides,
  }
}

function createChatSdk() {
  return {
    messages: [] as UIMessage[],
  }
}

const { fetchMock } = vi.hoisted(() => ({
  fetchMock: vi.fn(),
}))

mockNuxtImport('$fetch', () => fetchMock)

describe('useChatResearch', () => {
  let visibilityHandler: (() => void) | null = null
  let focusHandler: (() => void) | null = null

  beforeEach(() => {
    vi.useFakeTimers()
    visibilityHandler = null
    focusHandler = null

    vi.spyOn(document, 'addEventListener').mockImplementation(
      (type, handler) => {
        if (type === 'visibilitychange') {
          visibilityHandler = handler as () => void
        }
      },
    )
    vi.spyOn(document, 'removeEventListener').mockImplementation((type) => {
      if (type === 'visibilitychange') {
        visibilityHandler = null
      }
    })
    vi.spyOn(window, 'addEventListener').mockImplementation(
      (type, handler) => {
        if (type === 'focus') {
          focusHandler = handler as () => void
        }
      },
    )
    vi.spyOn(window, 'removeEventListener').mockImplementation((type) => {
      if (type === 'focus') {
        focusHandler = null
      }
    })
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    })

    fetchMock.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('starts a job, appends the user message locally, and begins polling', async () => {
    const chatSdk = createChatSdk()

    fetchMock.mockResolvedValueOnce({
      job: createJob({ status: 'pending' }),
    })

    const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

    const started = await research.startResearchJob({
      userMessage: {
        id: 'user-msg-1',
        parts: [{ type: 'text', text: 'Topic' }],
      },
    })

    expect(started).toBe(true)
    expect(chatSdk.messages).toHaveLength(1)
    expect(chatSdk.messages[0]?.id).toBe('user-msg-1')
    expect(chatSdk.messages[0]?.role).toBe('user')
    expect(research.researchJob.value?.status).toBe('pending')
    expect(research.isResearchJobActive.value).toBe(true)

    fetchMock.mockResolvedValueOnce({
      job: createJob({ status: 'running' }),
    })

    await vi.advanceTimersByTimeAsync(10_000)

    expect(fetchMock).toHaveBeenCalledWith('/api/v1/chats/chat-1/research')
    expect(research.researchJob.value?.status).toBe('running')
  })

  it('seeds a synthetic local-pending job before the POST resolves', async () => {
    const chatSdk = createChatSdk()
    const { userModel } = useUserModel()

    userModel.value = 'deep-research-preview-04-2026'

    let resolveFetch!: (value: { job: ResearchJobView }) => void

    fetchMock.mockReturnValueOnce(new Promise((resolve) => {
      resolveFetch = resolve
    }))

    const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

    const startPromise = research.startResearchJob({
      userMessage: { id: 'user-msg-1', parts: [] },
    })

    expect(research.researchJob.value).toEqual({
      publicId: 'local-pending',
      status: 'pending',
      provider: 'google',
      level: 'quick',
      modelId: 'deep-research-preview-04-2026',
      startedAt: null,
      error: null,
      resultMessageId: null,
      userMessageId: 'user-msg-1',
      answers: null,
    })

    resolveFetch({ job: createJob({ status: 'pending', modelId: 'deep-research-preview-04-2026' }) })
    await startPromise

    expect(research.researchJob.value?.publicId).toBe('job-1')
  })

  it('carries the submitted answers into the synthetic local-pending job', async () => {
    const chatSdk = createChatSdk()
    const { userModel } = useUserModel()

    userModel.value = 'deep-research-preview-04-2026'

    let resolveFetch!: (value: { job: ResearchJobView }) => void

    fetchMock.mockReturnValueOnce(new Promise((resolve) => {
      resolveFetch = resolve
    }))

    const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

    const startPromise = research.startResearchJob({
      userMessage: { id: 'user-msg-1', parts: [] },
      answers: [
        { id: 'q1', question: 'What is your budget?', answer: '$500' },
      ],
    })

    expect(research.researchJob.value?.answers).toEqual([
      { id: 'q1', question: 'What is your budget?', answer: '$500' },
    ])

    resolveFetch({ job: createJob({ status: 'pending' }) })
    await startPromise
  })

  it('reverts the synthetic pending job to null when starting a job fails', async () => {
    const chatSdk = createChatSdk()
    const { userModel } = useUserModel()

    userModel.value = 'deep-research-preview-04-2026'

    fetchMock.mockRejectedValueOnce(new Error('boom'))

    const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

    const started = await research.startResearchJob({
      userMessage: { id: 'user-msg-1', parts: [] },
    })

    expect(started).toBe(false)
    expect(research.researchJob.value).toBeNull()
    expect(research.isResearchJobActive.value).toBe(false)
  })

  it('returns false and surfaces an error when starting a job fails', async () => {
    const chatSdk = createChatSdk()

    fetchMock.mockRejectedValueOnce(new Error('boom'))

    const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

    const started = await research.startResearchJob({
      userMessage: { id: 'user-msg-1', parts: [] },
    })

    expect(started).toBe(false)
    expect(research.researchJob.value).toBeNull()
    expect(research.isResearchJobActive.value).toBe(false)
  })

  it('ticks the elapsed timer every second while a job is active', async () => {
    const chatSdk = createChatSdk()
    const startedAt = Date.now()

    fetchMock.mockResolvedValueOnce({
      job: createJob({ status: 'running', startedAt }),
    })

    const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

    await research.startResearchJob({
      userMessage: { id: 'user-msg-1', parts: [] },
    })

    fetchMock.mockResolvedValue({
      job: createJob({ status: 'running', startedAt }),
    })

    await vi.advanceTimersByTimeAsync(3_000)

    expect(research.researchElapsedMs.value).toBeGreaterThanOrEqual(3_000)
  })

  it('appends the completed message and stops polling', async () => {
    const chatSdk = createChatSdk()
    const reportMessage = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [],
    } as unknown as UIMessage

    fetchMock.mockResolvedValueOnce({
      job: createJob({ status: 'running' }),
    })

    const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

    await research.startResearchJob({
      userMessage: { id: 'user-msg-1', parts: [] },
    })

    fetchMock.mockResolvedValueOnce({
      job: createJob({ status: 'completed' }),
      message: reportMessage,
    })

    await vi.advanceTimersByTimeAsync(10_000)

    expect(research.researchJob.value?.status).toBe('completed')
    expect(
      chatSdk.messages.some(message => message.id === 'assistant-1'),
    ).toBe(true)
    expect(research.isResearchJobActive.value).toBe(false)

    fetchMock.mockClear()
    await vi.advanceTimersByTimeAsync(30_000)

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('maps the persisted usage column into metadata.usage when appending the completed message', async () => {
    const chatSdk = createChatSdk()
    const reportMessage = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [],
      createdAt: '2026-07-01T00:00:00.000Z',
      usage: {
        model: 'deep-research-preview-04-2026',
        provider: 'google',
        inputTokens: 49052,
        outputTokens: 35610,
        totalTokens: 84662,
        inputCost: 0.098104,
        outputCost: 0.28488,
      },
    } as unknown as UIMessage

    fetchMock.mockResolvedValueOnce({
      job: createJob({ status: 'running' }),
    })

    const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

    await research.startResearchJob({
      userMessage: { id: 'user-msg-1', parts: [] },
    })

    fetchMock.mockResolvedValueOnce({
      job: createJob({ status: 'completed' }),
      message: reportMessage,
    })

    await vi.advanceTimersByTimeAsync(10_000)

    const appended = chatSdk.messages.find((message) => {
      return message.id === 'assistant-1'
    })

    expect(appended?.metadata).toEqual({
      usage: {
        model: 'deep-research-preview-04-2026',
        provider: 'google',
        inputTokens: 49052,
        outputTokens: 35610,
        totalTokens: 84662,
        inputCost: 0.098104,
        outputCost: 0.28488,
      },
      createdAt: '2026-07-01T00:00:00.000Z',
    })
  })

  it('dedupes the completed message against one already appended', async () => {
    const chatSdk = createChatSdk()
    const reportMessage = {
      id: 'assistant-1',
      role: 'assistant',
      parts: [],
    } as unknown as UIMessage

    chatSdk.messages.push(reportMessage)

    fetchMock.mockResolvedValueOnce({
      job: createJob({ status: 'running' }),
    })

    const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

    await research.startResearchJob({
      userMessage: { id: 'user-msg-1', parts: [] },
    })

    fetchMock.mockResolvedValueOnce({
      job: createJob({ status: 'completed' }),
      message: reportMessage,
    })

    await vi.advanceTimersByTimeAsync(10_000)

    expect(
      chatSdk.messages.filter(message => message.id === 'assistant-1'),
    ).toHaveLength(1)
  })

  it('sets the job error and stops the loops on failure', async () => {
    const chatSdk = createChatSdk()

    fetchMock.mockResolvedValueOnce({
      job: createJob({ status: 'running' }),
    })

    const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

    await research.startResearchJob({
      userMessage: { id: 'user-msg-1', parts: [] },
    })

    fetchMock.mockResolvedValueOnce({
      job: createJob({
        status: 'failed',
        error: { code: 'unknown', message: 'Research failed' },
      }),
    })

    await vi.advanceTimersByTimeAsync(10_000)

    expect(research.researchJob.value?.status).toBe('failed')
    expect(research.researchJob.value?.error?.message).toBe(
      'Research failed',
    )
    expect(research.isResearchJobActive.value).toBe(false)

    fetchMock.mockClear()
    await vi.advanceTimersByTimeAsync(30_000)

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('cancels the job and stops polling', async () => {
    const chatSdk = createChatSdk()

    const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

    research.seedActiveResearchJob(createJob({ status: 'running' }))

    fetchMock.mockResolvedValueOnce({
      job: createJob({ status: 'cancelled' }),
    })

    await research.cancelResearchJob()

    expect(research.researchJob.value?.status).toBe('cancelled')
    expect(research.isResearchJobActive.value).toBe(false)

    fetchMock.mockClear()
    await vi.advanceTimersByTimeAsync(30_000)

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('polls immediately on visibilitychange and on window focus', async () => {
    const chatSdk = createChatSdk()

    const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

    fetchMock.mockResolvedValue({
      job: createJob({ status: 'running' }),
    })

    research.seedActiveResearchJob(createJob({ status: 'running' }))
    await Promise.resolve()

    fetchMock.mockClear()
    visibilityHandler?.()
    await Promise.resolve()

    expect(fetchMock).toHaveBeenCalledTimes(1)

    fetchMock.mockClear()
    focusHandler?.()
    await Promise.resolve()

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('seeds an already-active job from the chat GET and resumes polling', async () => {
    const chatSdk = createChatSdk()

    const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

    research.seedActiveResearchJob(createJob({ status: 'running' }))

    expect(research.isResearchJobActive.value).toBe(true)

    fetchMock.mockResolvedValueOnce({
      job: createJob({ status: 'running' }),
    })

    await vi.advanceTimersByTimeAsync(10_000)

    expect(fetchMock).toHaveBeenCalledWith('/api/v1/chats/chat-1/research')
  })

  it('dismissResearchJob clears the job and stops the loops', async () => {
    const chatSdk = createChatSdk()

    const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

    research.seedActiveResearchJob(createJob({ status: 'failed' }))
    research.dismissResearchJob()

    expect(research.researchJob.value).toBeNull()
    expect(research.researchElapsedMs.value).toBe(0)

    fetchMock.mockClear()
    await vi.advanceTimersByTimeAsync(30_000)

    expect(fetchMock).not.toHaveBeenCalled()
  })

  describe('researchStatusChecking', () => {
    it('is set immediately when seeding an active job, then clears once the poll settles', async () => {
      const chatSdk = createChatSdk()

      const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

      fetchMock.mockResolvedValueOnce({
        job: createJob({ status: 'running' }),
      })

      research.seedActiveResearchJob(createJob({ status: 'running' }))

      expect(research.researchStatusChecking.value).toBe(true)
      expect(fetchMock).toHaveBeenCalledWith('/api/v1/chats/chat-1/research')

      await vi.advanceTimersByTimeAsync(0)

      expect(research.researchStatusChecking.value).toBe(false)
    })

    it('is not set when seeding a terminal job', () => {
      const chatSdk = createChatSdk()

      const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

      research.seedActiveResearchJob(createJob({ status: 'failed' }))

      expect(research.researchStatusChecking.value).toBe(false)
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('is not set when starting a fresh job', async () => {
      const chatSdk = createChatSdk()

      fetchMock.mockResolvedValueOnce({
        job: createJob({ status: 'pending' }),
      })

      const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

      await research.startResearchJob({
        userMessage: { id: 'user-msg-1', parts: [] },
      })

      expect(research.researchStatusChecking.value).toBe(false)
    })

    it('is cleared by dismissResearchJob', () => {
      const chatSdk = createChatSdk()

      const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

      research.seedActiveResearchJob(createJob({ status: 'running' }))
      expect(research.researchStatusChecking.value).toBe(true)

      research.dismissResearchJob()

      expect(research.researchStatusChecking.value).toBe(false)
    })
  })

  describe('researchCurrentStep', () => {
    it('is set from the poll response while the job is running', async () => {
      const chatSdk = createChatSdk()

      fetchMock.mockResolvedValueOnce({
        job: createJob({ status: 'running' }),
      })

      const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

      await research.startResearchJob({
        userMessage: { id: 'user-msg-1', parts: [] },
      })

      expect(research.researchCurrentStep.value).toBeNull()

      fetchMock.mockResolvedValueOnce({
        job: createJob({ status: 'running' }),
        currentStep: { kind: 'search', text: 'best espresso machines 2026' },
      })

      await vi.advanceTimersByTimeAsync(10_000)

      expect(research.researchCurrentStep.value).toEqual({
        kind: 'search',
        text: 'best espresso machines 2026',
      })
    })

    it('clears once the job reaches a terminal status', async () => {
      const chatSdk = createChatSdk()

      fetchMock.mockResolvedValueOnce({
        job: createJob({ status: 'running' }),
      })

      const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

      await research.startResearchJob({
        userMessage: { id: 'user-msg-1', parts: [] },
      })

      fetchMock.mockResolvedValueOnce({
        job: createJob({ status: 'running' }),
        currentStep: { kind: 'search', text: 'best espresso machines 2026' },
      })

      await vi.advanceTimersByTimeAsync(10_000)

      expect(research.researchCurrentStep.value).not.toBeNull()

      fetchMock.mockResolvedValueOnce({
        job: createJob({ status: 'completed' }),
      })

      await vi.advanceTimersByTimeAsync(10_000)

      expect(research.researchCurrentStep.value).toBeNull()
    })

    it('is cleared by dismissResearchJob', () => {
      const chatSdk = createChatSdk()

      const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

      research.seedActiveResearchJob(createJob({ status: 'running' }))
      research.dismissResearchJob()

      expect(research.researchCurrentStep.value).toBeNull()
    })
  })

  describe('researchRecentSteps', () => {
    it('appends a distinct step to the rolling window', async () => {
      const chatSdk = createChatSdk()

      fetchMock.mockResolvedValueOnce({
        job: createJob({ status: 'running' }),
      })

      const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

      await research.startResearchJob({
        userMessage: { id: 'user-msg-1', parts: [] },
      })

      expect(research.researchRecentSteps.value).toEqual([])

      fetchMock.mockResolvedValueOnce({
        job: createJob({ status: 'running' }),
        currentStep: { kind: 'search', text: 'best espresso machines 2026' },
      })

      await vi.advanceTimersByTimeAsync(10_000)

      expect(research.researchRecentSteps.value).toEqual([
        { kind: 'search', text: 'best espresso machines 2026' },
      ])
    })

    it('dedupes a consecutive identical kind+text step', async () => {
      const chatSdk = createChatSdk()

      fetchMock.mockResolvedValueOnce({
        job: createJob({ status: 'running' }),
      })

      const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

      await research.startResearchJob({
        userMessage: { id: 'user-msg-1', parts: [] },
      })

      const step = { kind: 'search', text: 'best espresso machines 2026' }

      fetchMock.mockResolvedValueOnce({
        job: createJob({ status: 'running' }),
        currentStep: step,
      })

      await vi.advanceTimersByTimeAsync(10_000)

      fetchMock.mockResolvedValueOnce({
        job: createJob({ status: 'running' }),
        currentStep: step,
      })

      await vi.advanceTimersByTimeAsync(10_000)

      expect(research.researchRecentSteps.value).toEqual([step])
    })

    it('drops the oldest step once a 4th distinct step arrives, capped at 3, order preserved', async () => {
      const chatSdk = createChatSdk()

      fetchMock.mockResolvedValueOnce({
        job: createJob({ status: 'running' }),
      })

      const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

      await research.startResearchJob({
        userMessage: { id: 'user-msg-1', parts: [] },
      })

      const steps = [
        { kind: 'thought', text: 'Step one' },
        { kind: 'search', text: 'Step two' },
        { kind: 'read', text: 'https://example.com/step-three' },
        { kind: 'thought', text: 'Step four' },
      ] as const

      for (const step of steps) {
        fetchMock.mockResolvedValueOnce({
          job: createJob({ status: 'running' }),
          currentStep: step,
        })

        await vi.advanceTimersByTimeAsync(10_000)
      }

      expect(research.researchRecentSteps.value).toEqual(steps.slice(1))
    })

    it('clears the window once the job reaches a terminal status', async () => {
      const chatSdk = createChatSdk()

      fetchMock.mockResolvedValueOnce({
        job: createJob({ status: 'running' }),
      })

      const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

      await research.startResearchJob({
        userMessage: { id: 'user-msg-1', parts: [] },
      })

      fetchMock.mockResolvedValueOnce({
        job: createJob({ status: 'running' }),
        currentStep: { kind: 'search', text: 'best espresso machines 2026' },
      })

      await vi.advanceTimersByTimeAsync(10_000)

      expect(research.researchRecentSteps.value).not.toEqual([])

      fetchMock.mockResolvedValueOnce({
        job: createJob({ status: 'completed' }),
      })

      await vi.advanceTimersByTimeAsync(10_000)

      expect(research.researchRecentSteps.value).toEqual([])
    })

    it('is cleared by dismissResearchJob', () => {
      const chatSdk = createChatSdk()

      const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

      research.seedActiveResearchJob(createJob({ status: 'running' }))
      research.dismissResearchJob()

      expect(research.researchRecentSteps.value).toEqual([])
    })

    it('is cleared by dispose', async () => {
      const chatSdk = createChatSdk()

      fetchMock.mockResolvedValueOnce({
        job: createJob({ status: 'running' }),
      })

      const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

      await research.startResearchJob({
        userMessage: { id: 'user-msg-1', parts: [] },
      })

      fetchMock.mockResolvedValueOnce({
        job: createJob({ status: 'running' }),
        currentStep: { kind: 'search', text: 'best espresso machines 2026' },
      })

      await vi.advanceTimersByTimeAsync(10_000)

      expect(research.researchRecentSteps.value).not.toEqual([])

      research.dispose()

      expect(research.researchRecentSteps.value).toEqual([])
    })
  })

  describe('custom research', () => {
    const customStart = {
      model: 'deepseek-flash',
      options: {
        preset: 'quick' as const,
        searchProvider: 'exa' as const,
        costCapUsd: 0.5,
      },
    }

    it('sends the model and the options that the user accepted', async () => {
      const chatSdk = createChatSdk()

      fetchMock.mockReturnValueOnce(new Promise(() => {}))

      const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

      research.startResearchJob({
        userMessage: { id: 'user-msg-1', parts: [] },
        answers: [],
        custom: customStart,
      })

      expect(fetchMock).toHaveBeenCalledWith('/api/v1/chats/chat-1/research', {
        method: 'POST',
        body: {
          model: 'deepseek-flash',
          userMessage: { id: 'user-msg-1', parts: [] },
          answers: [],
          custom: customStart.options,
        },
      })
      expect(research.researchJob.value).toMatchObject({
        publicId: 'local-pending',
        provider: 'deepseek',
        level: 'quick',
        custom: { costCapUsd: 0.5, progress: null },
      })
      research.dispose()
    })

    it.each(['cancelled', 'failed'] as const)(
      'keeps a %s run only while its question is the last message',
      (status) => {
        const chatSdk = reactive(createChatSdk())
        const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })

        chatSdk.messages = [{ id: 'user-msg-1', role: 'user', parts: [] }]
        research.seedActiveResearchJob(createJob({ status: 'running' }))
        expect(research.currentResearchJob.value?.status).toBe('running')

        research.seedActiveResearchJob(createJob({ status }))
        expect(research.currentResearchJob.value?.status).toBe(status)

        chatSdk.messages = [
          ...chatSdk.messages,
          { id: 'user-msg-2', role: 'user', parts: [] },
        ]
        expect(research.currentResearchJob.value).toBeNull()
        research.dispose()
      },
    )

    it('takes the question back when the start fails', async () => {
      const chatSdk = createChatSdk()

      fetchMock.mockRejectedValueOnce(new Error('Too low'))

      const research = useChatResearch({ chatSlug: 'chat-1', chatSdk })
      const isStarted = await research.startResearchJob({
        userMessage: { id: 'user-msg-1', parts: [] },
        custom: customStart,
      })

      expect(isStarted).toBe(false)
      expect(chatSdk.messages).toEqual([])
      expect(research.researchJob.value).toBeNull()
    })

    it('shows the steps that the server lists', async () => {
      const recentSteps = [
        { kind: 'search', text: 'heat pump prices' },
        { kind: 'read', text: 'https://example.com/prices' },
      ]
      const research = useChatResearch({
        chatSlug: 'chat-1',
        chatSdk: createChatSdk(),
      })

      fetchMock.mockResolvedValueOnce({
        job: createJob({ status: 'running' }),
        currentStep: recentSteps[1],
        recentSteps,
      })
      research.seedActiveResearchJob(createJob({ status: 'running' }))
      await vi.advanceTimersByTimeAsync(0)

      expect(research.researchRecentSteps.value).toEqual(recentSteps)
      research.dispose()
    })

    it('asks for the report now', async () => {
      const research = useChatResearch({
        chatSlug: 'chat-1',
        chatSdk: createChatSdk(),
      })

      await research.stopResearchJob()

      expect(fetchMock).not.toHaveBeenCalled()

      fetchMock.mockResolvedValue({ job: createJob({ status: 'running' }) })
      research.seedActiveResearchJob(createJob({ status: 'running' }))
      await research.stopResearchJob()

      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/chats/chat-1/research/stop',
        { method: 'POST' },
      )
      research.dispose()
    })
  })
})
