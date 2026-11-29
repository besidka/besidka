import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'

const REPOSITORY_ROOT = join(import.meta.dirname, '..', '..', '..', '..')

const WAF_BLOCKED_SUBSTRINGS = [
  'debug',
  'login',
  '.key',
  'uploads',
  'php',
  'aws',
]

const WELL_KNOWN_EXACT_PATHS = new Set([
  '/.well-known/api-catalog',
  '/.well-known/ai-catalog.json',
  '/.well-known/poppy.json',
  '/.well-known/mcp-registry-auth',
  '/.well-known/openai-apps-challenge',
  '/.well-known/oauth-authorization-server',
  '/.well-known/openid-configuration',
  '/.well-known/oauth-protected-resource',
])

const WELL_KNOWN_PREFIXES = [
  '/.well-known/mcp/',
  '/.well-known/agent-skills/',
  '/.well-known/skills/',
  '/.well-known/oauth-protected-resource/',
]

const METHOD_SUFFIX = /\.(get|post|put|patch|delete|head|options)$/

function listFiles(directory: string): string[] {
  const entries = readdirSync(directory)

  return entries.flatMap((entry) => {
    const fullPath = join(directory, entry)

    return statSync(fullPath).isDirectory() ? listFiles(fullPath) : [fullPath]
  })
}

function toUrlPath(routesRoot: string, urlPrefix: string, file: string) {
  const relativePath = relative(routesRoot, file).split(sep).join('/')
  const withoutExtension = relativePath.replace(/\.(ts|js|mjs)$/, '')
  const withoutMethod = withoutExtension.replace(METHOD_SUFFIX, '')
  const segments = withoutMethod
    .split('/')
    .map((segment) => {
      return /^\[.*\]$/.test(segment) ? ':param' : segment
    })
  const lastSegment = segments.at(-1)

  if (lastSegment === 'index') {
    segments.pop()
  }

  return `${urlPrefix}${segments.join('/')}`.replace(/\/$/, '') || '/'
}

function collectRoutePaths(): string[] {
  const roots = [
    { directory: join(REPOSITORY_ROOT, 'server', 'api'), prefix: '/api/' },
    { directory: join(REPOSITORY_ROOT, 'server', 'routes'), prefix: '/' },
  ]

  return roots.flatMap(({ directory, prefix }) => {
    return listFiles(directory)
      .filter(file => /\.(ts|js|mjs)$/.test(file))
      .map(file => toUrlPath(directory, prefix, file))
  })
}

function isAllowedWellKnown(path: string): boolean {
  return WELL_KNOWN_EXACT_PATHS.has(path)
    || WELL_KNOWN_PREFIXES.some(prefix => path.startsWith(prefix))
}

function findViolation(path: string): string | null {
  const lowerCasePath = path.toLowerCase()

  if (lowerCasePath.includes('.well-known') && !isAllowedWellKnown(path)) {
    return '.well-known outside the allowlist'
  }

  const blocked = WAF_BLOCKED_SUBSTRINGS.find((substring) => {
    return lowerCasePath.includes(substring)
  })

  return blocked ? `contains "${blocked}"` : null
}

describe('server route paths against the zone WAF rule', () => {
  const routePaths = collectRoutePaths()

  it('finds the routes', () => {
    expect(routePaths.length).toBeGreaterThan(100)
    expect(routePaths).toContain('/api/v1/chats/:param/context')
    expect(routePaths).toContain('/.well-known/ai-catalog.json')
  })

  it('names no route with a path the "URL attackers" rule blocks', () => {
    const violations = routePaths
      .map((path) => {
        return { path, reason: findViolation(path) }
      })
      .filter(({ reason }) => {
        return reason
      })

    expect(
      violations,
      'A route path matches a clause of the Cloudflare zone rule "URL '
      + 'attackers" and answers 403 in production before reaching the app. '
      + 'Rename the route (docs/agent-readiness.md, owner runbook step 1).',
    ).toEqual([])
  })

  it('catches the paths the rule blocks', () => {
    expect(findViolation('/api/v1/chats/:param/debug-info')).toBe(
      'contains "debug"',
    )
    expect(findViolation('/api/v1/Login/x')).toBe('contains "login"')
    expect(findViolation('/x/.well-known/ai-catalog.json')).toBe(
      '.well-known outside the allowlist',
    )
    expect(findViolation('/.well-known/zzz')).toBe(
      '.well-known outside the allowlist',
    )
    expect(findViolation('/.well-known/ai-catalog.json')).toBeNull()
    expect(findViolation('/api/v1/chats/:param/support-info')).toBeNull()
  })
})

const PROBE_RULE_DOCUMENT = join(
  REPOSITORY_ROOT,
  'docs',
  'static-page-cache.md',
)

const PROBE_RULE_START = '(starts_with(http.request.uri.path, "/_nuxt/")'

const STUDIO_ASSET_PREFIX = '/_studio-app/1.7.0/'

interface ProbeRule {
  tokens: string[]
  extensions: string[]
  exactPaths: string[]
}

function readProbeRule(): ProbeRule {
  const document = readFileSync(PROBE_RULE_DOCUMENT, 'utf8')
  const start = document.indexOf(PROBE_RULE_START)
  const end = document.indexOf('\n```', start)
  const expression = document.slice(start, end)
  const tokens = [...expression.matchAll(
    /lower\(http\.request\.uri\.path\) contains "([^"]+)"/g,
  )].map((match) => {
    return match[1]
  })
  const extensions = (expression.match(
    /\.extension in \{([^}]*)\}/,
  )?.[1] ?? '').match(/"([^"]+)"/g)?.map((quoted) => {
    return quoted.slice(1, -1)
  }) ?? []
  const exactPaths = (expression.match(
    /uri\.path in \{([^}]*)\}\)\)$/,
  )?.[1] ?? '').match(/"([^"]+)"/g)?.map((quoted) => {
    return quoted.slice(1, -1)
  }) ?? []

  return { tokens, extensions, exactPaths }
}

function findProbeRuleMatch(path: string, rule: ProbeRule): string | null {
  if (path.startsWith('/_nuxt/') && path.endsWith('.map')) {
    return 'source map'
  }

  if (
    path.startsWith('/_nuxt/')
    || path.startsWith('/_studio-app/')
    || path === '/sw.js'
  ) {
    return null
  }

  if (path.includes('/.') && !path.startsWith('/.well-known/')) {
    return 'dot path'
  }

  if (path.endsWith('.js')) {
    return 'js file'
  }

  const fileName = path.split('/').at(-1) ?? ''
  const extension = fileName.includes('.')
    ? fileName.split('.').at(-1)?.toLowerCase() ?? ''
    : ''

  if (rule.extensions.includes(extension)) {
    return `extension ${extension}`
  }

  const lowerCasePath = path.toLowerCase()
  const token = rule.tokens.find((candidate) => {
    return lowerCasePath.includes(candidate)
  })

  if (token) {
    return `contains "${token}"`
  }

  return rule.exactPaths.includes(path) ? 'exact path' : null
}

function listPublicFiles(): string[] {
  const publicRoot = join(REPOSITORY_ROOT, 'public')

  return listFiles(publicRoot).map((file) => {
    return `/${relative(publicRoot, file).split(sep).join('/')}`
  })
}

function listPagePaths(): string[] {
  const pagesRoot = join(REPOSITORY_ROOT, 'app', 'pages')

  return listFiles(pagesRoot)
    .filter((file) => {
      return file.endsWith('.vue')
    })
    .map((file) => {
      const segments = relative(pagesRoot, file)
        .split(sep)
        .join('/')
        .replace(/\.vue$/, '')
        .split('/')
        .filter((segment) => {
          return !/^\(.*\)$/.test(segment)
        })
        .map((segment) => {
          return /^\[.*\]$/.test(segment) ? 'param' : segment
        })

      if (segments.at(-1) === 'index') {
        segments.pop()
      }

      return `/${segments.join('/')}`
    })
}

function listContentPaths(): string[] {
  const guides = readdirSync(join(REPOSITORY_ROOT, 'content', 'key-guides'))
  const legal = readdirSync(join(REPOSITORY_ROOT, 'content', 'legal'))

  return [
    ...guides.map((file) => {
      return `/guides/${file.replace(/\.md$/, '')}`
    }),
    ...guides.map((file) => {
      return `/raw/guides/${file.replace(/\.md$/, '')}.md`
    }),
    ...legal.map((file) => {
      return `/${file.replace(/\.md$/, '')}`
    }),
  ]
}

function listStudioAssetPaths(): string[] {
  const pnpmRoot = join(REPOSITORY_ROOT, 'node_modules', '.pnpm')

  if (!existsSync(pnpmRoot)) {
    return []
  }

  const studioPackage = readdirSync(pnpmRoot).find((entry) => {
    return entry.startsWith('nuxt-studio@')
  })

  if (!studioPackage) {
    return []
  }

  const appRoot = join(
    pnpmRoot,
    studioPackage,
    'node_modules',
    'nuxt-studio',
    'dist',
    'app',
  )

  return existsSync(appRoot)
    ? listFiles(appRoot).map((file) => {
      return `${STUDIO_ASSET_PREFIX}${file.split(sep).at(-1)}`
    })
    : []
}

describe('the prepared "Probe paths" WAF rule (docs/static-page-cache.md)', () => {
  const rule = readProbeRule()

  it('reads the lists out of the documented expression', () => {
    expect(rule.tokens.length).toBeGreaterThan(10)
    expect(rule.extensions).toContain('toml')
    expect(rule.exactPaths).toContain('/console')
  })

  it('matches none of the routes, pages, public files, guides or assets', () => {
    const paths = [
      ...collectRoutePaths(),
      ...listPagePaths(),
      ...listPublicFiles(),
      ...listContentPaths(),
      ...listStudioAssetPaths(),
      '/_nuxt/builds/latest.json',
      '/_nuxt/prisma-AbCdEfGh.js',
      '/_payload.json',
      '/api/_nuxt_icon/lucide.json',
      '/api/_nuxt_icon/simple-icons.json',
      '/_i18n/7f3167bd/en/messages.json',
      '/sw.js',
      '/sitemap.xml',
    ]
    const violations = paths
      .map((path) => {
        return { path, reason: findProbeRuleMatch(path, rule) }
      })
      .filter(({ reason }) => {
        return reason
      })

    expect(
      violations,
      'A path the app serves matches the documented "Probe paths" rule. '
      + 'Rename it or carve it out of the expression before the owner applies '
      + 'the rule, because zone rules never run on preview hosts.',
    ).toEqual([])
  })

  it('catches the probes seen in production', () => {
    for (const path of [
      '/_nuxt/C7CBDHxI.js.map',
      '/./CRzLMJPS.js',
      '/DxRFj9XP.js',
      '/config.json.js',
      '/.npmrc',
      '/.claude/.credentials.json',
      '/service_account.json',
      '/secrets/service-account.json',
      '/firebase-config.json',
      '/prisma/schema.prisma',
      '/railway.toml',
      '/credentials.ini',
      '/nuxt.config.ts',
      '/console',
      '/actuator/env',
    ]) {
      expect(findProbeRuleMatch(path, rule), path).not.toBeNull()
    }
  })

  it('leaves the files the app needs to the app', () => {
    for (const path of [
      '/sw.js',
      '/_nuxt/entry.js',
      '/_studio-app/1.7.0/prisma-CLoN-gBj.js',
      '/.well-known/ai-catalog.json',
      '/api/v1/connectors/abc/credentials',
    ]) {
      expect(findProbeRuleMatch(path, rule), path).toBeNull()
    }
  })
})
