import { describe, expect, it, vi } from 'vitest'
import { ruleMatchesPath } from '../../../node_modules/nuxt-agent-discovery/dist/runtime/shared/negotiation.js'
import {
  STATIC_HTML_PAGE_PATHS,
  STATIC_PAGE_CACHE_MAX_AGE_SECONDS,
  buildStaticPageCacheRouteRules,
  isStaticHtmlPagePath,
  isStaticPageCachePath,
} from '~~/config/static-page-cache'

vi.stubGlobal('defineNuxtConfig', <Configuration>(configuration: Configuration) => {
  return configuration
})
vi.stubEnv('NUXT_PUBLIC_BASE_URL', '')

const { default: configuration } = await import('../../../nuxt.config')

const CACHED_HTML_PATHS = [
  '/',
  '/byok',
  '/memory',
  '/privacy-policy',
  '/terms-of-use',
  '/cookie-policy',
  '/guides',
  '/guides/',
  '/guides/openai-api-key',
  '/guides/anthropic-api-key',
]

const UNCACHED_PATHS = [
  '/signin',
  '/signup',
  '/2fa',
  '/reset-password',
  '/new-password',
  '/chats',
  '/chats/new',
  '/chats/abc',
  '/profile',
  '/profile/keys',
  '/admin',
  '/admin/legal',
  '/files',
  '/shared/abc',
  '/artifacts',
  '/artifacts/abc',
  '/oauth/consent',
  '/privacy',
  '/terms',
  '/mcp',
  '/api/v1/features',
  '/api/auth/get-session',
  '/_nuxt/entry.js',
  '/_studio',
  '/sw.js',
]

function productionCacheRules() {
  const routeRules = configuration.$production?.routeRules ?? {}

  return Object.entries(routeRules).filter(([, rule]) => {
    return Boolean((rule as { cache?: unknown }).cache)
  })
}

function isCoveredByCacheRule(pathname: string): boolean {
  return productionCacheRules().some(([route]) => {
    return ruleMatchesPath(route, pathname)
  })
}

describe('static page cache route rules', () => {
  it('gives every rule the same build-keyed, non-swr, one hour cache', () => {
    const rules = productionCacheRules()

    expect(rules.length).toBeGreaterThan(0)

    for (const [, rule] of rules) {
      const { cache } = rule as {
        cache: { swr: boolean, maxAge: number, name: string }
      }

      expect(cache.swr).toBe(false)
      expect(cache.maxAge).toBe(STATIC_PAGE_CACHE_MAX_AGE_SECONDS)
      expect(cache.maxAge).toBe(3600)
      expect(cache.name).toBeTruthy()
    }
  })

  it('uses one build id for every cache name', () => {
    const names = new Set(productionCacheRules().map(([, rule]) => {
      return (rule as { cache: { name: string } }).cache.name
    }))

    expect(names.size).toBe(1)
  })

  it('caches the landing page, the guides, the legal pages and the raw twins',
    () => {
      for (const path of [
        ...CACHED_HTML_PATHS,
        '/raw',
        '/raw/guides/byok.md',
      ]) {
        expect(isCoveredByCacheRule(path), path).toBe(true)
      }
    })

  it('never caches sign-in, sign-up, password pages or any app page', () => {
    for (const path of UNCACHED_PATHS) {
      expect(isCoveredByCacheRule(path), path).toBe(false)
    }
  })

  it('never stores an error response, so a missing guide is not cached',
    async () => {
      const { default: cacheSource } = await import(
        'nitropack/runtime/internal/cache?raw'
      )

      expect(cacheSource).toContain('entry.value.code >= 400')
    })

  it('does not add cache rules to the development configuration', () => {
    const developmentRules = configuration.$development?.routeRules ?? {}

    for (const rule of Object.values(developmentRules)) {
      expect((rule as { cache?: unknown }).cache).toBeUndefined()
    }
  })

  it('builds rules keyed by the build id it is given', () => {
    const rules = buildStaticPageCacheRouteRules('build-abc') as Record<
      string,
      { cache: { name: string } }
    >

    expect(Object.keys(rules)).toEqual([
      ...STATIC_HTML_PAGE_PATHS,
      '/guides/**',
      '/raw/**',
    ])

    for (const rule of Object.values(rules)) {
      expect(rule.cache.name).toBe('build-abc')
    }
  })
})

describe('static page path helpers', () => {
  it('agree with the route rules on which HTML pages are cached', () => {
    for (const path of CACHED_HTML_PATHS) {
      expect(isStaticHtmlPagePath(path), path).toBe(true)
    }

    for (const path of UNCACHED_PATHS) {
      expect(isStaticHtmlPagePath(path), path).toBe(false)
      expect(isStaticPageCachePath(path), path).toBe(false)
    }
  })

  it('treats a trailing slash like the bare path', () => {
    expect(isStaticHtmlPagePath('/privacy-policy/')).toBe(true)
    expect(isStaticHtmlPagePath('/guides/openai-api-key/')).toBe(true)
  })

  it('covers the bare guides and raw paths that the wildcard rules match',
    () => {
      for (const path of ['/guides', '/guides/']) {
        expect(isStaticHtmlPagePath(path), path).toBe(true)
      }

      for (const path of ['/raw', '/raw/']) {
        expect(isStaticHtmlPagePath(path), path).toBe(false)
        expect(isStaticPageCachePath(path), path).toBe(true)
      }

      expect(isStaticHtmlPagePath('/guidesx')).toBe(false)
      expect(isStaticPageCachePath('/rawx')).toBe(false)
    })

  it('keeps the raw twins out of the HTML set but inside the cache set', () => {
    expect(isStaticHtmlPagePath('/raw/guides/byok.md')).toBe(false)
    expect(isStaticPageCachePath('/raw/guides/byok.md')).toBe(true)
    expect(isStaticPageCachePath('/rawx')).toBe(false)
  })
})
