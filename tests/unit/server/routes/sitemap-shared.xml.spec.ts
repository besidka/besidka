import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  return { listShareSitemapEntries: vi.fn() }
})

vi.mock('nuxt/server', () => {
  return {
    defineEventHandler: (handler: unknown) => {
      return handler
    },
  }
})

vi.mock('~~/server/utils/chats/share-sitemap', async (importOriginal) => {
  return {
    ...await importOriginal<
      typeof import('~~/server/utils/chats/share-sitemap')
    >(),
    listShareSitemapEntries: mocks.listShareSitemapEntries,
  }
})

describe('GET /sitemap-shared.xml', () => {
  beforeEach(() => {
    vi.stubGlobal('useDb', () => ({}))
    vi.stubGlobal('getSiteOrigin', () => 'https://besidka.com')
  })

  it('serves the listed shares as XML that is itself not indexed', async () => {
    mocks.listShareSitemapEntries.mockResolvedValue([{
      slug: '01ABC',
      lastModified: new Date('2026-11-20T08:30:00Z'),
    }])

    const event = { res: { headers: new Headers() } }
    const { default: handler } = await import(
      '~~/server/routes/sitemap-shared.xml.get'
    )
    const body = await (handler as (event: unknown) => unknown)(event)

    expect(body).toContain('<loc>https://besidka.com/shared/01ABC</loc>')
    expect(event.res.headers.get('content-type'))
      .toBe('application/xml; charset=utf-8')
    expect(event.res.headers.get('x-robots-tag')).toBe('noindex')
  })
})
