import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computed } from 'vue'
import type { CustomResearchStartOptions } from '#shared/types/research-custom.d'
import { useCustomResearchSetup } from '../../../app/composables/custom-research-setup'

const mocks = vi.hoisted(() => ({
  fetch: vi.fn(),
  clear: vi.fn(),
  useErrorMessage: vi.fn(),
  gateway: undefined as string | undefined,
}))

mockNuxtImport('$fetch', () => mocks.fetch)
mockNuxtImport('useErrorMessage', () => mocks.useErrorMessage)
mockNuxtImport('useComposerDeepResearch', () => () => ({
  modelRequest: computed(() => ({
    model: 'deepseek-flash',
    ...(mocks.gateway ? { gateway: mocks.gateway } : {}),
  })),
  clear: mocks.clear,
}))

const question = { id: 'q1', question: 'Which years?', kind: 'text' }
const answer = { id: 'q1', question: 'Which years?', answer: '2026' }
const options: CustomResearchStartOptions = {
  preset: 'standard',
  searchProvider: 'exa',
  costCapUsd: 0.5,
}

describe('useCustomResearchSetup', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.gateway = undefined
  })

  it('asks the questions first and then shows the start card', async () => {
    mocks.fetch.mockResolvedValue({ questions: [question] })

    const setup = useCustomResearchSetup()

    await setup.begin('Bees')

    expect(mocks.fetch).toHaveBeenCalledWith(
      '/api/v1/chats/research/clarify',
      {
        method: 'POST',
        body: { model: 'deepseek-flash', topic: 'Bees', custom: {} },
      },
    )
    expect(setup.isOpen.value).toBe(true)
    expect(setup.answers.value).toBeNull()

    setup.submitAnswers([answer])

    expect(setup.clarification.value).toBeNull()
    expect(setup.answers.value).toEqual([answer])
  })

  it('names the chat that the topic continues', async () => {
    mocks.fetch.mockResolvedValue({ questions: [] })

    await useCustomResearchSetup('chat-1').begin('Bees')

    expect(mocks.fetch.mock.calls[0]?.[1].body.chatSlug).toBe('chat-1')
  })

  it('sends the gateway of the picked model', async () => {
    mocks.gateway = 'openrouter'
    mocks.fetch.mockResolvedValue({ questions: [] })

    await useCustomResearchSetup().begin('Bees')

    expect(mocks.fetch.mock.calls[0]?.[1].body.custom)
      .toEqual({ gateway: 'openrouter' })
  })

  it('goes straight to the start card without questions', async () => {
    mocks.fetch.mockResolvedValue({ questions: [] })

    const setup = useCustomResearchSetup()

    await setup.begin('Bees')

    expect(setup.answers.value).toEqual([])
  })

  it('never starts by itself when the questions fail', async () => {
    mocks.fetch.mockRejectedValue(new Error('No'))

    const setup = useCustomResearchSetup()

    await setup.begin('Bees')

    expect(mocks.useErrorMessage).toHaveBeenCalledOnce()
    expect(mocks.fetch).toHaveBeenCalledOnce()
    expect(setup.answers.value).toEqual([])
    expect(setup.isOpen.value).toBe(true)
  })

  it('opens again with the same message id when a start fails', async () => {
    mocks.fetch.mockResolvedValue({ questions: [] })

    const setup = useCustomResearchSetup()
    const run = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true)

    await setup.begin('Bees')

    const started = setup.start(options, run)

    expect(setup.isOpen.value).toBe(false)
    await started
    expect(setup.isOpen.value).toBe(true)
    expect(setup.lastOptions.value).toEqual(options)
    expect(mocks.clear).not.toHaveBeenCalled()

    await setup.start(options, run)

    expect(run.mock.calls[0]?.[0]).toMatchObject({
      topic: 'Bees',
      answers: [],
      model: 'deepseek-flash',
      options,
    })
    expect(run.mock.calls[1]?.[0].messageId)
      .toBe(run.mock.calls[0]?.[0].messageId)
    expect(setup.isOpen.value).toBe(false)
    expect(setup.lastOptions.value).toBeNull()
    expect(mocks.clear).toHaveBeenCalledOnce()
  })

  it('starts once when the button is pressed twice', async () => {
    mocks.fetch.mockResolvedValue({ questions: [] })

    const setup = useCustomResearchSetup()
    const run = vi.fn().mockResolvedValue(true)

    await setup.begin('Bees')
    await Promise.all([setup.start(options, run), setup.start(options, run)])

    expect(run).toHaveBeenCalledOnce()
  })

  it('gives the topic back and drops late questions on cancel', async () => {
    let answerFetch: (value: unknown) => void = () => {}

    mocks.fetch.mockReturnValue(new Promise((resolve) => {
      answerFetch = resolve
    }))

    const setup = useCustomResearchSetup()
    const begun = setup.begin('Bees')

    expect(setup.isClarifying.value).toBe(true)
    expect(setup.cancel()).toBe('Bees')

    answerFetch({ questions: [question] })
    await begun

    expect(setup.isOpen.value).toBe(false)
    expect(setup.clarification.value).toBeNull()
  })
})
