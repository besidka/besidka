import { describe, expect, it, vi } from 'vitest'
import {
  checkProviderKey,
  isKeyCheckSupported,
} from '../../../../../server/utils/keys/check'

function fetcherReturning(status: number, body = '') {
  return vi.fn(async () => new Response(body, { status })) as unknown as
    typeof fetch
}

describe('checkProviderKey', () => {
  it('treats a 200 as valid and sends the key the provider way', async () => {
    const fetcher = fetcherReturning(200, '{}')

    await expect(checkProviderKey('anthropic', 'sk-ant-1', fetcher))
      .resolves.toEqual({ status: 'valid' })

    const [url, init] = (fetcher as any).mock.calls[0]

    expect(url).toBe('https://api.anthropic.com/v1/models?limit=1')
    expect(init.headers).toEqual({
      'x-api-key': 'sk-ant-1',
      'anthropic-version': '2023-06-01',
    })
    expect(init.method).toBe('GET')
  })

  it('reports 401 and 403 as rejected', async () => {
    await expect(checkProviderKey('openai', 'k', fetcherReturning(401)))
      .resolves.toEqual({ status: 'rejected', reason: 'rejected' })
    await expect(checkProviderKey('deepseek', 'k', fetcherReturning(403)))
      .resolves.toEqual({ status: 'rejected', reason: 'forbidden' })
  })

  it('reads Google\'s 400 API_KEY_INVALID as rejected', async () => {
    const body = JSON.stringify({
      error: { status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] },
    })

    await expect(checkProviderKey('google', 'k', fetcherReturning(400, body)))
      .resolves.toEqual({ status: 'rejected', reason: 'rejected' })
    await expect(checkProviderKey('openai', 'k', fetcherReturning(400, body)))
      .resolves.toEqual({ status: 'unknown' })
  })

  it('reads xAI\'s 400 "Incorrect API key provided" as rejected', async () => {
    const body = JSON.stringify({
      code: 'invalid-argument',
      error: 'Incorrect API key provided: sk***56. You can obtain an API key'
        + ' from https://console.x.ai.',
    })

    await expect(checkProviderKey('xai', 'k', fetcherReturning(400, body)))
      .resolves.toEqual({ status: 'rejected', reason: 'rejected' })
    await expect(checkProviderKey('xai', 'k', fetcherReturning(400, '{}')))
      .resolves.toEqual({ status: 'unknown' })
  })

  it('never calls a rate limit, outage or network error rejected', async () => {
    const failing = vi.fn(async () => {
      throw new Error('network down')
    }) as unknown as typeof fetch

    await expect(checkProviderKey('xai', 'k', fetcherReturning(429)))
      .resolves.toEqual({ status: 'unknown' })
    await expect(checkProviderKey('xai', 'k', fetcherReturning(503)))
      .resolves.toEqual({ status: 'unknown' })
    await expect(checkProviderKey('xai', 'k', failing))
      .resolves.toEqual({ status: 'unknown' })
  })

  it('does not check gateways that need more than a key', async () => {
    const fetcher = fetcherReturning(200)

    expect(isKeyCheckSupported('vercel-gateway')).toBe(false)
    expect(isKeyCheckSupported('cloudflare-gateway')).toBe(false)
    await expect(checkProviderKey('vercel-gateway', 'k', fetcher))
      .resolves.toEqual({ status: 'unknown' })
    expect(fetcher).not.toHaveBeenCalled()
  })
})
