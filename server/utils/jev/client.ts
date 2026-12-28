import { APICallError, experimental_decide } from 'ai'
import type {
  Experimental_DecisionModel,
  Experimental_DecisionQuestion,
  Experimental_DecisionState,
} from 'ai'
import { createTypeSafeAi } from '@ai-sdk/typesafe-ai'
import {
  JEV_INPUT_USD_PER_MILLION_TOKENS,
  JEV_MODEL_ID,
} from '#shared/utils/jev-policy'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import { readApiKey, withoutKeyLimit } from '~~/server/utils/keys/resolver'
import { recordKeyError, recordKeyUsage } from '~~/server/utils/keys/usage'

type DbClient = ReturnType<typeof useDb>

export const JEV_KEY_PROVIDER = 'typesafe'

export type JevFailureStatus
  = | 'unauthorized'
    | 'rate-limited'
    | 'timeout'
    | 'network'
    | 'error'

export type JevStatus = 'ok' | 'key-error' | JevFailureStatus

export type JevQuestions = Record<string, Experimental_DecisionQuestion>

export type JevProbabilities = Record<string, number>

export type JevDecideResult
  = | {
    ok: true
    status: 'ok'
    probabilities: JevProbabilities
    inputTokens: number | null
    latencyMs: number
  }
  | {
    ok: false
    status: JevFailureStatus
    latencyMs: number
  }

export interface JevDecideInput {
  model: Experimental_DecisionModel
  state: Experimental_DecisionState
  questions: JevQuestions
  timeoutMs: number
  abortSignal?: AbortSignal
}

const MAX_RETRIES = 0
const UNAUTHORIZED_STATUSES = new Set([401, 403])
const RATE_LIMITED_STATUSES = new Set([429, 529])
const TIMEOUT_ERROR_NAMES = new Set(['TimeoutError', 'AbortError'])

function readErrorStatus(exception: unknown): number | undefined {
  if (APICallError.isInstance(exception)) {
    return exception.statusCode
  }

  const lastError = (exception as { lastError?: unknown } | null)?.lastError

  if (lastError && APICallError.isInstance(lastError)) {
    return lastError.statusCode
  }

  return undefined
}

function isTimeoutError(exception: unknown): boolean {
  let current: unknown = exception

  while (current instanceof Error) {
    if (TIMEOUT_ERROR_NAMES.has(current.name)) {
      return true
    }

    current = current.cause
  }

  return false
}

/**
 * Maps a failed Jev call to a status. Every status means Jev was unavailable
 * and the caller falls back to its behavior without a TypeSafe AI key. A
 * refusal answer (`Experimental_DecisionRefusalError`) is `error`.
 */
export function classifyJevFailure(exception: unknown): JevFailureStatus {
  const status = readErrorStatus(exception)

  if (status !== undefined && UNAUTHORIZED_STATUSES.has(status)) {
    return 'unauthorized'
  }

  if (status !== undefined && RATE_LIMITED_STATUSES.has(status)) {
    return 'rate-limited'
  }

  if (isTimeoutError(exception)) {
    return 'timeout'
  }

  if (status !== undefined) {
    return 'error'
  }

  if (APICallError.isInstance(exception) || exception instanceof TypeError) {
    return 'network'
  }

  return 'error'
}

type JevDecisionModel = Extract<
  Experimental_DecisionModel,
  { specificationVersion: 'v4', doDecide: unknown }
>

/** Counts every check on the key of an organization in its usage (BES-765). */
function meterDecisionModel(
  model: JevDecisionModel,
  scope: KeyScope,
): JevDecisionModel {
  return {
    specificationVersion: model.specificationVersion,
    provider: model.provider,
    modelId: model.modelId,
    supportedQuestionTypes: model.supportedQuestionTypes,
    async doDecide(options) {
      const check = {
        scope,
        provider: JEV_KEY_PROVIDER,
        feature: 'checks',
        model: JEV_MODEL_ID,
      } as const
      let result: Awaited<ReturnType<JevDecisionModel['doDecide']>>

      try {
        result = await model.doDecide(options)
      } catch (exception) {
        await recordKeyError(check, exception)

        throw exception
      }

      const inputTokens = result.usage?.inputTokens

      await recordKeyUsage({
        ...check,
        inputTokens,
        cost: inputTokens === undefined
          ? null
          : inputTokens * JEV_INPUT_USD_PER_MILLION_TOKENS / 1_000_000,
      })

      return result
    },
  }
}

/**
 * Builds the pinned Jev decision model for a decrypted key, or `null` for an
 * empty key so the SDK never falls back to the `TYPESAFE_AI_API_KEY` env var.
 * With the scope of the key its use is counted.
 */
export function createJevDecisionModel(
  apiKey: string,
  scope?: KeyScope,
): Experimental_DecisionModel | null {
  const trimmed = apiKey.trim()

  if (!trimmed) {
    return null
  }

  const model = createTypeSafeAi({ apiKey: trimmed })
    .decisionModel(JEV_MODEL_ID)

  return scope?.space.type === 'organization'
    ? meterDecisionModel(model, scope)
    : model
}

/**
 * Reads and decrypts the user's saved TypeSafe AI key: one D1 read and one
 * decrypt. Returns `null` without a key; a failing read or decryption throws
 * so the caller can log it as `key-error`.
 *
 * The checks go on at the monthly limit of a member and still count. Their
 * callers read a missing key as "switched off", so the limit would let text
 * through that nobody has checked for injected instructions.
 */
export async function readJevApiKey(input: {
  db: DbClient
  scope: KeyScope
}): Promise<string | null> {
  return await readApiKey({
    db: input.db,
    scope: withoutKeyLimit(input.scope),
    provider: JEV_KEY_PROVIDER,
  })
}

function readProbabilities(
  answers: Record<string, unknown>,
): JevProbabilities {
  const probabilities: JevProbabilities = {}

  for (const [id, answer] of Object.entries(answers)) {
    const probability = (answer as { probability?: unknown } | undefined)
      ?.probability

    if (typeof probability === 'number') {
      probabilities[id] = probability
    }
  }

  return probabilities
}

function combineSignals(
  timeoutMs: number,
  abortSignal: AbortSignal | undefined,
): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs)

  return abortSignal
    ? AbortSignal.any([abortSignal, timeoutSignal])
    : timeoutSignal
}

/**
 * One Jev call through the AI SDK's `experimental_decide`, with no retries,
 * a hard `timeoutMs` and an optional caller abort. It never throws: a failure
 * comes back as `{ ok: false, status }` from `classifyJevFailure`, so every
 * role can fall back in its own safe direction. Boolean answers are returned
 * as probabilities keyed by question id.
 */
export async function jevDecide(
  input: JevDecideInput,
): Promise<JevDecideResult> {
  const startedAt = Date.now()

  try {
    const result = await experimental_decide({
      model: input.model,
      state: input.state,
      questions: input.questions,
      maxRetries: MAX_RETRIES,
      abortSignal: combineSignals(input.timeoutMs, input.abortSignal),
    })

    return {
      ok: true,
      status: 'ok',
      probabilities: readProbabilities(
        result.answers as Record<string, unknown>,
      ),
      inputTokens: result.usage?.inputTokens ?? null,
      latencyMs: Date.now() - startedAt,
    }
  } catch (exception) {
    return {
      ok: false,
      status: classifyJevFailure(exception),
      latencyMs: Date.now() - startedAt,
    }
  }
}
