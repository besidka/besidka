import { describe, expect, it } from 'vitest'
import {
  withUncacheableAssetError,
} from '~~/server/utils/http/asset-error-cache-control'

const IMMUTABLE = 'public, max-age=31536000, immutable'

describe('withUncacheableAssetError', () => {
  it('makes a missing immutable asset uncacheable', async () => {
    const response = withUncacheableAssetError(new Response('', {
      status: 404,
      statusText: 'Not Found',
      headers: { 'cache-control': IMMUTABLE, 'x-robots-tag': 'noindex' },
    }))

    expect(response.status).toBe(404)
    expect(response.statusText).toBe('Not Found')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('x-robots-tag')).toBe('noindex')
    expect(await response.text()).toBe('')
  })

  it('keeps a found asset cached for a year', () => {
    const original = new Response('export {}', {
      headers: { 'cache-control': IMMUTABLE },
    })

    expect(withUncacheableAssetError(original)).toBe(original)
  })

  it('leaves errors without immutable caching alone', () => {
    const noCache = new Response('', {
      status: 404,
      headers: { 'cache-control': 'private, no-store' },
    })
    const immutableLookalike = new Response('', {
      status: 500,
      headers: { 'cache-control': 'max-age=60, not-immutable' },
    })
    const withoutHeader = new Response('', { status: 503 })

    expect(withUncacheableAssetError(noCache)).toBe(noCache)
    expect(withUncacheableAssetError(immutableLookalike))
      .toBe(immutableLookalike)
    expect(withUncacheableAssetError(withoutHeader)).toBe(withoutHeader)
  })
})
