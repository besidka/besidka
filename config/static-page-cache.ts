export const STATIC_PAGE_CACHE_MAX_AGE_SECONDS = 3600

export const RAW_TWIN_PREFIX = '/raw/'

export const STATIC_HTML_PAGE_PATHS = [
  '/',
  '/byok',
  '/memory',
  '/privacy-policy',
  '/terms-of-use',
  '/cookie-policy',
] as const

export const STATIC_HTML_PAGE_PREFIXES = ['/guides/'] as const

export const STATIC_PAGE_CACHE_ROUTES = [
  ...STATIC_HTML_PAGE_PATHS,
  ...STATIC_HTML_PAGE_PREFIXES.map((prefix) => {
    return `${prefix}**`
  }),
  `${RAW_TWIN_PREFIX}**`,
] as const

function withoutTrailingSlash(pathname: string): string {
  return pathname.length > 1 && pathname.endsWith('/')
    ? pathname.slice(0, -1)
    : pathname
}

export function isStaticHtmlPagePath(pathname: string): boolean {
  const normalizedPathname = withoutTrailingSlash(pathname)

  return STATIC_HTML_PAGE_PATHS.some((path) => {
    return path === normalizedPathname
  }) || STATIC_HTML_PAGE_PREFIXES.some((prefix) => {
    return normalizedPathname.startsWith(prefix)
      || normalizedPathname === withoutTrailingSlash(prefix)
  })
}

export function isStaticPageCachePath(pathname: string): boolean {
  return isStaticHtmlPagePath(pathname)
    || pathname.startsWith(RAW_TWIN_PREFIX)
    || withoutTrailingSlash(pathname) === withoutTrailingSlash(RAW_TWIN_PREFIX)
}

export function buildStaticPageCacheRouteRules(buildId: string) {
  return Object.fromEntries(
    STATIC_PAGE_CACHE_ROUTES.map((route) => {
      return [
        route,
        {
          cache: {
            swr: false,
            maxAge: STATIC_PAGE_CACHE_MAX_AGE_SECONDS,
            name: buildId,
          },
        },
      ]
    }),
  )
}
