import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clarifyCustomResearch } from '~~/server/utils/research/custom/clarify'
import {
  createScriptedResearchModel,
} from '../../../../setup/helpers/research-run'
import { personalKeyScope } from '~~/server/utils/keys/resolver'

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

function createAnswer(ownWords: string, question: string): string {
  return JSON.stringify({ ownWords, questions: [{ question }] })
}

async function run(chatContext: string, ...answers: string[]) {
  const scripted = createScriptedResearchModel(() => answers.shift() ?? '')

  mocks.resolveResearchModel.mockResolvedValue(scripted.model)
  mocks.loadSendableResearchChatContext.mockResolvedValue(chatContext)

  const { questions } = await clarifyCustomResearch({
    event: {} as never,
    logger: { set: vi.fn() } as never,
    scope: personalKeyScope(1),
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

  it('asks once more when a Ukrainian gets questions in Russian', async () => {
    const { questions, requests } = await run(
      '',
      createAnswer('Чи це правда?', 'Какой период вас интересует?'),
      createAnswer('Чи це правда?', 'Який період вас цікавить?'),
    )

    expect(questions).toEqual(['Який період вас цікавить?'])
    expect(requests).toHaveLength(2)
    expect(requests[1]!.prompt).toContain('The user writes in Ukrainian')
  })

  it.each([
    ['Чи це правда?', 'Який період?'],
    ['Это правда?', 'Какой период вас интересует? Это важно.'],
    ['Is this true?', 'Which period?'],
  ])('asks once for %j', async (ownWords, question) => {
    const { questions, requests } = await run(
      '', createAnswer(ownWords, question),
    )

    expect(questions).toEqual([question])
    expect(requests).toHaveLength(1)
  })
})
