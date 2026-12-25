import type { LanguageModelV4CallOptions } from '@ai-sdk/provider'
import { MockLanguageModelV4 } from 'ai/test'
import { describe, expect, it } from 'vitest'
import {
  generateResearchClarifications,
  rewriteResearchBrief,
} from '~~/server/utils/research/clarify'
import {
  OWN_WORDS_RULE,
  RESEARCH_LANGUAGE_RULE,
} from '~~/server/utils/research/custom/prompts'

const CLARIFICATIONS = {
  questions: [
    { id: 'q1', question: 'Which region?', kind: 'text' },
    { id: 'q2', question: 'How deep?', kind: 'choice', options: ['A', 'B'] },
  ],
}

function createModel(text: string) {
  const calls: LanguageModelV4CallOptions[] = []
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      calls.push(options)

      return {
        content: [{ type: 'text', text }],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage: {
          inputTokens: {
            total: 1,
            noCache: 1,
            cacheRead: undefined,
            cacheWrite: undefined,
          },
          outputTokens: { total: 1, text: 1, reasoning: undefined },
        },
        warnings: [],
      }
    },
  })

  return { model, calls }
}

/** The text as it stands inside the JSON of a request. */
function quote(text: string): string {
  return JSON.stringify(text).slice(1, -1)
}

describe('generateResearchClarifications', () => {
  it('asks for JSON in the clarification schema and returns it', async () => {
    const { model, calls } = createModel(JSON.stringify(CLARIFICATIONS))

    expect(await generateResearchClarifications({
      instance: model,
      topic: 'Solar power',
    })).toEqual(CLARIFICATIONS)
    expect(calls).toHaveLength(1)
    expect(calls[0]!.responseFormat).toMatchObject({
      type: 'json',
      name: 'ResearchClarifications',
      schema: { required: ['questions'] },
    })
    expect(calls[0]!.providerOptions)
      .toEqual({ openai: { strictJsonSchema: false } })
    expect(JSON.stringify(calls[0]!.prompt)).toContain('Solar power')
    expect(JSON.stringify(calls[0]!.prompt)).toContain(quote(OWN_WORDS_RULE))
  })

  it('throws when the answer does not match the schema', async () => {
    const { model } = createModel('{"questions":[]}')

    await expect(generateResearchClarifications({
      instance: model,
      topic: 'Solar power',
    })).rejects.toThrow()
  })
})

describe('the chat before the topic', () => {
  const chatContext = 'User: Tell me about home batteries'

  it('reaches both requests of a hosted agent', async () => {
    const questions = createModel(JSON.stringify(CLARIFICATIONS))
    const brief = createModel('The brief')
    const topic = 'What do they cost?'

    await generateResearchClarifications({
      instance: questions.model, topic, chatContext,
    })
    await rewriteResearchBrief({
      instance: brief.model, topic, answers: [], chatContext,
    })

    for (const { calls } of [questions, brief]) {
      expect(JSON.stringify(calls[0]!.prompt))
        .toContain(quote(`<chat>\n${chatContext}\n</chat>\n\nTopic: ${topic}`))
    }
  })

  it('leaves no trace in the prompt of a first message', async () => {
    const { model, calls } = createModel('The brief')

    await rewriteResearchBrief({
      instance: model, topic: 'Solar power', answers: [],
    })

    expect(JSON.stringify(calls[0]!.prompt)).not.toContain('<chat>')
  })
})

describe('rewriteResearchBrief', () => {
  it('keeps the language of the topic', async () => {
    const { model, calls } = createModel('The brief')

    expect(await rewriteResearchBrief({
      instance: model,
      topic: 'Solar power',
      answers: [],
    })).toBe('The brief')
    expect(JSON.stringify(calls[0]!.prompt))
      .toContain(quote(RESEARCH_LANGUAGE_RULE))
  })
})
