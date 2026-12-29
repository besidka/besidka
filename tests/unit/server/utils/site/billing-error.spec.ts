import { APICallError } from '@ai-sdk/provider'
import { createOpenRouter } from '@openrouter/ai-sdk-provider'
import { RetryError, generateText } from 'ai'
import { expect, it } from 'vitest'
import { isBillingError } from '~~/server/utils/site/billing-error'

function createError(statusCode: number, body?: unknown, message = '') {
  return new APICallError({
    message,
    statusCode,
    responseBody: body === undefined ? undefined : JSON.stringify(body),
    url: 'https://example.com',
    requestBodyValues: {},
  })
}

function createMessageError(statusCode: number, message: string) {
  return createError(statusCode, { error: { message } }, message)
}

async function callOpenRouter(status: number, error: unknown) {
  const openrouter = createOpenRouter({
    apiKey: 'made-up',
    fetch: async () => Response.json({ error }, { status }),
  })

  try {
    await generateText({
      model: openrouter.chat('openai/gpt-6-luna'),
      prompt: 'Hi',
      maxRetries: 0,
    })
  } catch (exception) {
    return exception
  }
}

it.each([
  ['any 402', createError(402)],
  ['Anthropic', createMessageError(400, 'Your credit balance is too low to '
  + 'access the Anthropic API.')],
  ['the limit of an Anthropic account', createMessageError(400, 'You have '
  + 'reached your specified API usage limits.')],
  ['OpenAI', createError(429, {
    error: { type: 'insufficient_quota', message: 'You exceeded your quota' },
  })],
  ['Google', createError(429, [{
    error: {
      code: 429,
      message: 'Your project has exceeded its monthly spending cap.',
      status: 'RESOURCE_EXHAUSTED',
    },
  }])],
  ['a billing account of Google', createMessageError(429, 'Your billing '
  + 'account has exceeded its monthly spending cap.')],
  ['xAI', createError(403, {
    code: 'The caller does not have permission',
    error: 'Your team 12-ab has either used all available credits or reached '
      + 'its monthly spending limit.',
  })],
  ['Moonshot', createError(429, {
    error: { type: 'exceeded_current_quota_error', message: 'Suspended' },
  })],
  ['Qwen', createError(400, { code: 'Arrearage', message: 'Access denied.' })],
  ['a last attempt', new RetryError({
    message: 'Failed',
    reason: 'maxRetriesExceeded',
    errors: [createError(500), createError(402)],
  })],
])('knows a billing problem: %s', (_name, error) => {
  expect(isBillingError(error)).toBe(true)
})

it.each([
  ['too many requests', createMessageError(429, 'Rate limit reached')],
  ['the daily quota of Google', createMessageError(429, 'You exceeded your '
  + 'current quota, please check your plan and billing details. For more '
  + 'information on this error, head to: https://ai.google.dev/gemini-api')],
  ['a refused key', createMessageError(401, 'invalid x-api-key')],
  ['an outage that names credits', createMessageError(
    500, 'insufficient balance',
  )],
  ['the name of a tool', createError(400, {
    error: {
      code: 'invalid_function_parameters',
      message: 'Invalid schema for function \'insufficient_quota\'',
    },
  })],
  ['a quoted text', createMessageError(
    400, 'Your tool "used all available credits" is not valid',
  )],
  ['words outside the error of the provider', createError(
    400, { error: { message: 'Bad request' }, input: 'insufficient balance' },
    'insufficient balance',
  )],
  ['a body that is no JSON', new APICallError({
    message: 'insufficient balance',
    statusCode: 403,
    responseBody: '<p>insufficient_quota</p>',
    url: 'https://example.com',
    requestBodyValues: {},
  })],
  ['a message without a status', new Error('credit balance is too low')],
  ['nothing', undefined],
])('does not stop an offer for %s', (_name, error) => {
  expect(isBillingError(error)).toBe(false)
})

it('never reads the words of a person that OpenRouter repeats', async () => {
  expect(isBillingError(await callOpenRouter(403, {
    code: 403,
    message: 'Your input was flagged for "violence"',
    metadata: {
      reasons: ['violence'],
      flagged_input: 'my insufficient balance, insufficient_quota',
      provider_name: 'OpenAI',
    },
  }))).toBe(false)
})

it.each([
  ['openrouter_key_limit', 403, true],
  ['openrouter_guardrail_budget', 403, true],
  ['openrouter_workspace_budget', 403, true],
  ['openrouter_guardrail_budget', 500, false],
  ['openrouter_byok_limit', 403, false],
  ['openrouter_in_flight_budget', 402, false],
  [undefined, 402, true],
  [undefined, 403, false],
])('knows the limits of OpenRouter: %s, %d', async (source, status, isKnown) => {
  expect(isBillingError(await callOpenRouter(status, {
    code: status, message: 'Refused', metadata: { limit_source: source },
  }))).toBe(isKnown)
})
