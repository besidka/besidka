import { beforeAll, describe, expect, it, vi } from 'vitest'
import { STATIC_HTML_PAGE_PATHS } from '~~/config/static-page-cache'

type DropQueryFromCachedRender = typeof import(
  '~~/server/plugins/cached-render-without-query'
)['dropQueryFromCachedRender']

let dropQueryFromCachedRender: DropQueryFromCachedRender
let registerPlugin: (nitroApp: unknown) => void

beforeAll(async () => {
  vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)

  const plugin = await import('~~/server/plugins/cached-render-without-query')

  dropQueryFromCachedRender = plugin.dropQueryFromCachedRender
  registerPlugin = plugin.default as never
})

function createRenderEvent(url: string, isCached: boolean) {
  return {
    _path: url,
    get path() {
      return this._path
    },
    context: isCached ? { cache: { options: {} } } : {},
    node: { req: { url } },
  }
}

function runHook(url: string, isCached = true) {
  const event = createRenderEvent(url, isCached)

  dropQueryFromCachedRender({ event } as never)

  return event
}

describe('cached render without query plugin', () => {
  it('registers on the nitro render:before hook', () => {
    const hook = vi.fn()

    registerPlugin({ hooks: { hook } })

    expect(hook).toHaveBeenCalledWith(
      'render:before',
      dropQueryFromCachedRender,
    )
  })

  it.each([
    ...STATIC_HTML_PAGE_PATHS,
    '/guides/openai-api-key',
    '/guides/openai-api-key/_payload.json',
  ])('renders %s without the query when the render is cached', (path) => {
    expect(runHook(`${path}?utm_source=reddit&t=30`).path).toBe(path)
    expect(runHook(`${path}?a=1?b=2`).path).toBe(path)
    expect(runHook(`${path}?`).path).toBe(path)
    expect(runHook(path).path).toBe(path)
  })

  it('keeps the query when the render is not cached', () => {
    expect(runHook('/?utm_source=reddit', false).path)
      .toBe('/?utm_source=reddit')
  })

  it('keeps the query of a path whose cache key has it', () => {
    for (const url of [
      '/signin?next=%2Fchats',
      '/shared/abc?x=1',
      '/chats/new?x=1',
    ]) {
      expect(runHook(url).path).toBe(url)
    }
  })

  it('leaves the shared node request alone, so logs keep the query', () => {
    expect(runHook('/?utm_source=reddit').node.req.url)
      .toBe('/?utm_source=reddit')
  })

  it('runs before nitro calls the page renderer', async () => {
    const { default: rendererSource } = await import(
      'nitropack/runtime/internal/renderer?raw'
    )
    const hookPosition = rendererSource.indexOf('callHook("render:before"')
    const renderPosition = rendererSource.indexOf('ctx.render(event)')

    expect(hookPosition).toBeGreaterThan(-1)
    expect(renderPosition).toBeGreaterThan(hookPosition)
  })
})
