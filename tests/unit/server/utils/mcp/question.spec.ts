import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRuntimeConfig } from '#app/nuxt'
import {
  MCP_QUESTION_KEY,
  MCP_QUESTION_TTL_SECONDS,
  isMcpQuestionResult,
  readMcpQuestion,
} from '~~/server/utils/mcp/question'

const ARGUMENTS = { id: 'skl1', baseVersion: 1 }
const DATA = { pendingVersion: 2 }

interface RequestOverrides {
  elicitation?: unknown
  inputResponses?: unknown
  state?: string
}

function modernRequest(overrides: RequestOverrides = {}) {
  return {
    mcpReq: {
      method: 'tools/call',
      envelope: {
        'io.modelcontextprotocol/clientCapabilities': {
          elicitation: 'elicitation' in overrides
            ? overrides.elicitation
            : {},
        },
      },
      inputResponses: overrides.inputResponses,
      requestState: () => overrides.state,
    },
  }
}

async function readQuestion(
  overrides: RequestOverrides = {},
  owner: Partial<Parameters<typeof readMcpQuestion>[0]> = {},
) {
  return await readMcpQuestion({
    request: modernRequest(overrides),
    toolName: 'update_skill',
    toolArguments: ARGUMENTS,
    userId: 42,
    clientId: 'client-abc',
    ...owner,
  })
}

async function askQuestion() {
  const question = await readQuestion()
  const result = await question!.ask({
    message: 'Use it?',
    title: 'Your choice',
    yes: 'Use',
    no: 'Keep',
    data: DATA,
  })

  return result as {
    resultType: string
    inputRequests: Record<string, {
      method: string
      params: {
        mode: string
        message: string
        requestedSchema: Record<string, unknown>
      }
    }>
    requestState: string
  }
}

function answer(response: Record<string, unknown>) {
  return { [MCP_QUESTION_KEY]: response }
}

const YES = answer({ action: 'accept', content: { decision: 'yes' } })

describe('questions to the user over MCP', () => {
  const config = useRuntimeConfig() as unknown as Record<string, unknown>
  const originalEncryptionKey = config.encryptionKey

  beforeEach(() => {
    config.encryptionKey = 'test-encryption-key'
  })

  afterEach(() => {
    vi.useRealTimers()
    config.encryptionKey = originalEncryptionKey
  })

  it('is absent for a call on an older version', async () => {
    const input = {
      toolName: 'update_skill',
      toolArguments: ARGUMENTS,
      userId: 42,
      clientId: 'client-abc',
    }

    expect(await readMcpQuestion({ ...input, request: undefined }))
      .toBeUndefined()
    expect(await readMcpQuestion({
      ...input,
      request: { signal: null, requestId: 1 },
    })).toBeUndefined()
  })

  it.each([
    [{}, true],
    [{ form: {} }, true],
    [{ form: {}, url: {} }, true],
    [{ url: {} }, false],
    [undefined, false],
  ])('reads whether the app shows forms from %j', async (
    elicitation,
    canAsk,
  ) => {
    const question = await readQuestion({ elicitation })

    expect(question).toMatchObject({ canAsk, answer: null })
  })

  it('asks with one required choice and a signed state', async () => {
    const result = await askQuestion()
    const request = result.inputRequests[MCP_QUESTION_KEY]!

    expect(isMcpQuestionResult(result)).toBe(true)
    expect(request.method).toBe('elicitation/create')
    expect(request.params).toMatchObject({
      mode: 'form',
      message: 'Use it?',
      requestedSchema: {
        type: 'object',
        required: ['decision'],
        properties: {
          decision: {
            type: 'string',
            oneOf: [
              { const: 'yes', title: 'Use' },
              { const: 'no', title: 'Keep' },
            ],
          },
        },
      },
    })
    expect(result.requestState).not.toBe('')
  })

  it.each([
    [{ action: 'accept', content: { decision: 'yes' } }, 'accepted'],
    [{ action: 'accept', content: { decision: 'no' } }, 'declined'],
    [{ action: 'decline' }, 'declined'],
    [{ action: 'decline', content: { decision: 'yes' } }, 'declined'],
    [{ action: 'cancel' }, 'unanswered'],
    [{ action: 'cancel', content: { decision: 'yes' } }, 'unanswered'],
    [{ action: 'accept' }, 'unanswered'],
    [{ action: 'accept', content: {} }, 'unanswered'],
    [{ action: 'accept', content: { decision: true } }, 'unanswered'],
  ])('reads the answer %j as %s', async (response, status) => {
    const { requestState } = await askQuestion()
    const question = await readQuestion({
      inputResponses: answer(response),
      state: requestState,
    })

    expect(question!.answer).toEqual({ status, data: DATA })
  })

  it('reads a state without a response as unanswered', async () => {
    const { requestState } = await askQuestion()
    const question = await readQuestion({ state: requestState })

    expect(question!.answer).toEqual({ status: 'unanswered', data: DATA })
  })

  it.each([
    ['another user', { userId: 43 }],
    ['another app', { clientId: 'client-xyz' }],
    ['another tool', { toolName: 'rename_skill' }],
    ['other arguments', { toolArguments: { ...ARGUMENTS, baseVersion: 2 } }],
  ])('refuses an answer to a question of %s', async (_name, owner) => {
    const { requestState } = await askQuestion()
    const question = await readQuestion(
      { inputResponses: YES, state: requestState },
      owner,
    )

    expect(question!.answer).toEqual({ status: 'invalid' })
  })

  it('refuses an answer without a state or with a changed one', async () => {
    const { requestState } = await askQuestion()
    const [version, , signature] = requestState.split('.')
    const forgedBody = btoa(JSON.stringify({ p: { data: DATA } }))

    for (const state of [
      undefined,
      '',
      'nonsense',
      `${requestState}x`,
      `${version}.${forgedBody}.${signature}`,
    ]) {
      const question = await readQuestion({ inputResponses: YES, state })

      expect(question!.answer).toEqual({ status: 'invalid' })
    }
  })

  it('refuses a state signed with another key', async () => {
    const { requestState } = await askQuestion()

    config.encryptionKey = 'another-encryption-key'

    const question = await readQuestion({
      inputResponses: YES,
      state: requestState,
    })

    expect(question!.answer).toEqual({ status: 'invalid' })
  })

  it('refuses a late answer', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })

    const { requestState } = await askQuestion()

    vi.advanceTimersByTime((MCP_QUESTION_TTL_SECONDS - 5) * 1000)

    expect((await readQuestion({
      inputResponses: YES,
      state: requestState,
    }))!.answer).toMatchObject({ status: 'accepted' })

    vi.advanceTimersByTime(10_000)

    expect((await readQuestion({
      inputResponses: YES,
      state: requestState,
    }))!.answer).toEqual({ status: 'invalid' })
  })

  it('does not ask without a secret to sign with', async () => {
    config.encryptionKey = ''

    await expect(askQuestion()).rejects.toThrow('Missing question state secret')
  })
})
