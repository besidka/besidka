import { APICallError } from '@ai-sdk/provider'
import { RetryError } from 'ai'
import { expect, it } from 'vitest'
import { isBillingError } from '~~/server/utils/site/billing-error'

function createError(statusCode: number, message = '', responseBody = '') {
  return new APICallError({
    message,
    statusCode,
    responseBody,
    url: 'https://example.com',
    requestBodyValues: {},
  })
}

it.each([
  ['any 402', createError(402)],
  ['Anthropic', createError(400, 'Your credit balance is too low to access '
  + 'the Anthropic API.')],
  ['OpenAI', createError(429, 'You exceeded your current quota', JSON.stringify({
    error: { code: 'insufficient_quota' },
  }))],
  ['Google', createError(429, 'Your project has exceeded its monthly spending '
  + 'cap.')],
  ['xAI', createError(403, 'Your team has either used all available credits '
  + 'or reached its monthly spending limit.')],
  ['Qwen', createError(400, 'Access denied.', '{"code":"Arrearage"}')],
  ['a last attempt', new RetryError({
    message: 'Failed',
    reason: 'maxRetriesExceeded',
    errors: [createError(500), createError(402)],
  })],
])('knows a billing problem: %s', (_name, error) => {
  expect(isBillingError(error)).toBe(true)
})

it.each([
  ['too many requests', createError(429, 'Rate limit reached')],
  ['the daily quota of Google', createError(429, 'You exceeded your current '
  + 'quota, please check your plan and billing details. For more information '
  + 'on this error, head to: https://ai.google.dev/gemini-api/docs')],
  ['a refused key', createError(401, 'invalid x-api-key')],
  ['an outage that names credits', createError(500, 'insufficient balance')],
  ['a message without a status', new Error('credit balance is too low')],
  ['nothing', undefined],
])('does not stop an offer for %s', (_name, error) => {
  expect(isBillingError(error)).toBe(false)
})
