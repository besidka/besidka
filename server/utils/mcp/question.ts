import {
  CLIENT_CAPABILITIES_META_KEY,
  createRequestStateCodec,
  inputRequired,
  inputResponse,
} from '@modelcontextprotocol/server'
import type {
  ClientCapabilities,
  InputRequiredResult,
  ServerContext,
} from '@modelcontextprotocol/server'
import { createError } from 'evlog'
import { sha256Hex } from '#shared/utils/knowledge-hash'
import type {
  BesidkaToolAnswer,
  BesidkaToolQuestion,
  BesidkaToolQuestionInput,
} from '~~/server/utils/besidka-tools/types'
import { deriveHkdfBytes } from '~~/server/utils/hkdf'

export const MCP_QUESTION_KEY = 'confirm'

export const MCP_QUESTION_FIELD = 'decision'

export const MCP_QUESTION_YES = 'yes'

export const MCP_QUESTION_NO = 'no'

/**
 * Claude can hold a question open for a little under four minutes and asks
 * servers to take the answer for at least four.
 */
export const MCP_QUESTION_TTL_SECONDS = 600

export const MCP_QUESTION_MESSAGE_MAX_CHARACTERS = 4000

const QUESTION_STATE_HKDF_INFO = 'besidka/mcp-question-state/v1'

interface QuestionStatePayload {
  argumentsSha256: string
  data: unknown
}

interface McpQuestionOwner {
  userId: number
  clientId: string
  toolName: string
}

/**
 * The context of a call on MCP specification 2026-07-28. Calls on an older
 * version come from another SDK and carry no `mcpReq`.
 */
function readModernContext(request: unknown): ServerContext | null {
  return typeof request === 'object' && request !== null && 'mcpReq' in request
    ? request as ServerContext
    : null
}

/**
 * Whether this call takes a form. An empty `elicitation` object means forms,
 * and a client that lists only `url` cannot show one.
 */
function takesForms(context: ServerContext): boolean {
  const envelope = context.mcpReq.envelope as
    | Record<string, ClientCapabilities | undefined>
    | undefined
  const elicitation = envelope?.[CLIENT_CAPABILITIES_META_KEY]?.elicitation

  if (!elicitation) {
    return false
  }

  return Boolean(elicitation.form) || !elicitation.url
}

async function createStateCodec(owner: McpQuestionOwner) {
  const encryptionKey = String(useRuntimeConfig().encryptionKey ?? '')

  if (!encryptionKey) {
    throw createError({
      message: 'Missing question state secret',
      status: 500,
      why: 'NUXT_ENCRYPTION_KEY is not configured',
    })
  }

  return createRequestStateCodec<QuestionStatePayload>({
    key: await deriveHkdfBytes(encryptionKey, QUESTION_STATE_HKDF_INFO),
    ttlSeconds: MCP_QUESTION_TTL_SECONDS,
    bind: () => {
      return [owner.toolName, owner.userId, owner.clientId].join('\0')
    },
  })
}

function readDecision(
  context: ServerContext,
): Exclude<BesidkaToolAnswer['status'], 'invalid'> {
  const response = inputResponse(
    context.mcpReq.inputResponses,
    MCP_QUESTION_KEY,
  )

  if (response.kind !== 'elicit') {
    return 'unanswered'
  }

  if (response.action === 'decline') {
    return 'declined'
  }

  const decision = response.action === 'accept'
    ? response.content?.[MCP_QUESTION_FIELD]
    : undefined

  if (decision === MCP_QUESTION_YES) {
    return 'accepted'
  }

  return decision === MCP_QUESTION_NO ? 'declined' : 'unanswered'
}

async function readAnswer(
  context: ServerContext,
  owner: McpQuestionOwner,
  argumentsSha256: string,
): Promise<BesidkaToolAnswer | null> {
  const state = context.mcpReq.requestState()

  if (state === undefined && !context.mcpReq.inputResponses) {
    return null
  }

  if (typeof state !== 'string') {
    return { status: 'invalid' }
  }

  const codec = await createStateCodec(owner)
  let payload: QuestionStatePayload

  try {
    payload = await codec.verify(state, context)
  } catch {
    return { status: 'invalid' }
  }

  if (payload.argumentsSha256 !== argumentsSha256) {
    return { status: 'invalid' }
  }

  return { status: readDecision(context), data: payload.data }
}

/**
 * Lets a tool ask the person a yes or no question inside the connected app,
 * with MCP elicitation. Undefined for a client on an older version of the
 * specification.
 *
 * The answer comes back as a repeat of the same call. What the question was
 * about travels through the client as a signed state, valid for ten minutes
 * and only for the same user, client, tool and arguments. The model has no
 * way to add an answer: it writes the arguments of a call, and the client
 * writes the answer. Whether a person gave it is the client's word.
 */
export async function readMcpQuestion(input: {
  request: unknown
  toolName: string
  toolArguments: unknown
  userId: number
  clientId: string
}): Promise<BesidkaToolQuestion | undefined> {
  const context = readModernContext(input.request)

  if (!context) {
    return undefined
  }

  const owner: McpQuestionOwner = {
    userId: input.userId,
    clientId: input.clientId,
    toolName: input.toolName,
  }
  const argumentsSha256 = await sha256Hex(
    JSON.stringify(input.toolArguments ?? null),
  )

  return {
    canAsk: takesForms(context),
    answer: await readAnswer(context, owner, argumentsSha256),
    ask: async (question: BesidkaToolQuestionInput) => {
      const codec = await createStateCodec(owner)

      return inputRequired({
        inputRequests: {
          [MCP_QUESTION_KEY]: inputRequired.elicit({
            mode: 'form',
            message: question.message.slice(
              0,
              MCP_QUESTION_MESSAGE_MAX_CHARACTERS,
            ),
            requestedSchema: {
              type: 'object',
              properties: {
                [MCP_QUESTION_FIELD]: {
                  type: 'string',
                  title: question.title,
                  oneOf: [
                    { const: MCP_QUESTION_YES, title: question.yes },
                    { const: MCP_QUESTION_NO, title: question.no },
                  ],
                  default: MCP_QUESTION_YES,
                },
              },
              required: [MCP_QUESTION_FIELD],
            },
          }),
        },
        requestState: await codec.mint({
          argumentsSha256,
          data: question.data,
        }, context),
      })
    },
  }
}

export function isMcpQuestionResult(
  result: unknown,
): result is InputRequiredResult {
  return typeof result === 'object'
    && result !== null
    && 'resultType' in result
    && result.resultType === 'input_required'
}
