import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clarifyCustomResearch } from '~~/server/utils/research/custom/clarify'
import {
  createScriptedResearchModel,
} from '../../../../setup/helpers/research-run'

const mocks = vi.hoisted(() => {
  return {
    resolveResearchModel: vi.fn(),
    loadSendableResearchChatContext: vi.fn(),
  }
})

vi.mock('~~/server/utils/research/custom/model', () => {
  return { resolveResearchModel: mocks.resolveResearchModel }
})
vi.mock('~~/server/utils/research/chat-context', () => {
  return {
    loadSendableResearchChatContext: mocks.loadSendableResearchChatContext,
  }
})
vi.mock('~~/server/utils/research/custom/start', () => {
  return { isResearchMockTopic: () => false, requireCustomResearch: vi.fn() }
})

const QUESTIONS = JSON.stringify({
  ownWords: 'How much?',
  questions: [{ question: 'Which country?' }],
})

async function run(chatContext: string, ...answers: string[]) {
  const scripted = createScriptedResearchModel(() => answers.shift() ?? '')

  mocks.resolveResearchModel.mockResolvedValue(scripted.model)
  mocks.loadSendableResearchChatContext.mockResolvedValue(chatContext)

  const { questions } = await clarifyCustomResearch({
    event: {} as never,
    logger: { set: vi.fn() } as never,
    userId: 1,
    modelId: 'model',
    gatewayId: 'openrouter',
    topic: 'How much do they cost?',
    chatSlug: undefined,
  })

  return {
    questions: questions.map(({ question }) => question),
    requests: scripted.requests,
  }
}

describe('clarifyCustomResearch', () => {
  beforeEach(() => {
    vi.stubGlobal('useDb', () => ({}))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('asks from the subject without the chat', async () => {
    const { questions, requests } = await run(
      'User: Our customer Acme wants batteries',
      '{"subject":"Prices of home batteries"}',
      QUESTIONS,
    )

    expect(questions).toEqual(['Which country?'])
    expect(requests).toHaveLength(2)
    expect(requests[0]!.prompt).toContain('Acme')
    expect(requests[1]!.prompt).not.toMatch(/<chat>|Acme/)
    expect(requests[1]!.prompt).toContain(
      'What the request is about: Prices of home batteries',
    )
  })

  it('asks once when nothing came before', async () => {
    const { questions, requests } = await run('', QUESTIONS)

    expect(questions).toEqual(['Which country?'])
    expect(requests).toHaveLength(1)
    expect(requests[0]!.prompt).not.toMatch(/chat|is about/)
  })
})
