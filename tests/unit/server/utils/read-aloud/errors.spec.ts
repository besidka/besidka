import { APICallError } from '@ai-sdk/provider'
import { describe, expect, it } from 'vitest'
import {
  createReadAloudProviderError,
} from '~~/server/utils/read-aloud/errors'

function refusal(statusCode: number, code?: string) {
  return new APICallError({
    message: 'SECRET provider text',
    url: 'https://provider.test',
    requestBodyValues: {},
    statusCode,
    data: code ? { error: { code } } : undefined,
  })
}

describe('createReadAloudProviderError', () => {
  it.each([
    [refusal(401), 'read-aloud-key-refused'],
    [refusal(402), 'read-aloud-no-credits'],
    [refusal(429, 'insufficient_quota'), 'read-aloud-no-credits'],
    [refusal(429), 'read-aloud-provider-limit'],
    [refusal(500), 'read-aloud-provider-error'],
    [new Error('SECRET'), 'read-aloud-provider-error'],
    [new DOMException('x', 'TimeoutError'), 'read-aloud-provider-timeout'],
  ])('explains %s as %s', (exception, code) => {
    const error = createReadAloudProviderError(exception, 'xAI')

    expect(error).toMatchObject({ code })
    expect(error.fix).toBeTruthy()
    expect(JSON.stringify(error)).not.toContain('SECRET')
  })

  it('never answers with a status that signs the user out', () => {
    expect(createReadAloudProviderError(refusal(401), 'xAI').status)
      .not.toBe(401)
  })
})
