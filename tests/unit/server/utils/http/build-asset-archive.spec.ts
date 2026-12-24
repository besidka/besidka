import { describe, expect, it, vi } from 'vitest'
import {
  findArchivedBuildAssetName,
  withArchivedBuildAsset,
} from '~~/server/utils/http/build-asset-archive'

const ORIGIN = 'https://besidka.com'

function createStorage(entries: Record<string, string> = {}) {
  return {
    get: vi.fn(async (key: string) => {
      return key in entries ? new Response(entries[key]).body : null
    }),
  }
}

function createMiss(): Response {
  return new Response('', { status: 404 })
}

describe('findArchivedBuildAssetName', () => {
  it.each([
    ['/_nuxt/BdYGvvOj.js', 'BdYGvvOj.js'],
    ['/_nuxt/C6KCW_M-.js?import', 'C6KCW_M-.js'],
    ['/_nuxt/document-render-Cb54ubTD.js', 'document-render-Cb54ubTD.js'],
    ['/_nuxt/entry.D7IRt6Pp.css', 'entry.D7IRt6Pp.css'],
  ])('finds the archive name of %s', (path, name) => {
    expect(findArchivedBuildAssetName(new Request(`${ORIGIN}${path}`)))
      .toBe(name)
  })

  it.each([
    '/_nuxt/builds/latest.json',
    '/_nuxt/builds/meta/267c5150-1285-4548-8914-3d8c0f12e6d7.json',
    '/_nuxt/builds/BdYGvvOj.js',
    '/_nuxt/BdYGvvOj.js.map',
    '/_nuxt/app.js',
    '/_nuxt/%2e%2e/BdYGvvOj.js',
    '/_nuxt/',
    '/BdYGvvOj.js',
    '/api/v1/chats',
  ])('ignores %s', (path) => {
    expect(findArchivedBuildAssetName(new Request(`${ORIGIN}${path}`)))
      .toBeUndefined()
  })

  it('ignores a method that does not read', () => {
    expect(findArchivedBuildAssetName(
      new Request(`${ORIGIN}/_nuxt/BdYGvvOj.js`, { method: 'POST' }),
    )).toBeUndefined()
  })
})

describe('withArchivedBuildAsset', () => {
  it('serves a chunk of the other build from the archive', async () => {
    const storage = createStorage({
      'build-asset:BdYGvvOj.js': 'export {}',
    })
    const response = await withArchivedBuildAsset(
      new Request(`${ORIGIN}/_nuxt/BdYGvvOj.js`),
      createMiss(),
      storage,
    )

    expect(response.status).toBe(200)
    expect(await response.text()).toBe('export {}')
    expect(response.headers.get('content-type'))
      .toBe('text/javascript; charset=utf-8')
    expect(response.headers.get('cache-control'))
      .toBe('public, max-age=31536000, immutable')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
  })

  it('serves a style with its own type', async () => {
    const response = await withArchivedBuildAsset(
      new Request(`${ORIGIN}/_nuxt/entry.D7IRt6Pp.css`),
      createMiss(),
      createStorage({ 'build-asset:entry.D7IRt6Pp.css': 'a{}' }),
    )

    expect(response.headers.get('content-type'))
      .toBe('text/css; charset=utf-8')
  })

  it('answers HEAD without a body', async () => {
    const response = await withArchivedBuildAsset(
      new Request(`${ORIGIN}/_nuxt/BdYGvvOj.js`, { method: 'HEAD' }),
      createMiss(),
      createStorage({ 'build-asset:BdYGvvOj.js': 'export {}' }),
    )

    expect(response.status).toBe(200)
    expect(response.body).toBeNull()
  })

  it('never reads the archive for a found file or another path', async () => {
    const storage = createStorage()
    const found = new Response('export {}')
    const missingPage = createMiss()

    expect(await withArchivedBuildAsset(
      new Request(`${ORIGIN}/_nuxt/BdYGvvOj.js`),
      found,
      storage,
    )).toBe(found)
    expect(await withArchivedBuildAsset(
      new Request(`${ORIGIN}/nope`),
      missingPage,
      storage,
    )).toBe(missingPage)
    expect(storage.get).not.toHaveBeenCalled()
  })

  it('keeps the 404 when the archive has nothing or fails', async () => {
    const request = new Request(`${ORIGIN}/_nuxt/BdYGvvOj.js`)
    const miss = createMiss()
    const failing = {
      get: vi.fn(async () => {
        throw new Error('KV is down')
      }),
    }

    expect(await withArchivedBuildAsset(request, miss, createStorage()))
      .toBe(miss)
    expect(await withArchivedBuildAsset(request, miss, failing)).toBe(miss)
    expect(await withArchivedBuildAsset(request, miss, undefined)).toBe(miss)
  })
})
