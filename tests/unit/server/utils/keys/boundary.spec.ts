import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = process.cwd()
const SOURCE_DIRECTORIES = ['server', 'shared', 'workers', 'packages']
const RESOLVER_FILE = 'server/utils/keys/resolver.ts'
const OWN_CLIENT_FILE = 'server/utils/google/byo-client.ts'
const PROFILE_ROUTES = 'server/api/v1/profiles/keys/'
const ORGANIZATION_STORE_FILE = 'server/utils/keys/organization-store.ts'
const SITE_STORE_FILE = 'server/utils/keys/site-store.ts'
const FREE_ACCESS_FILE = 'server/utils/site/free-access.ts'
const OFFER_STORE_FILE = 'server/utils/site/offers.ts'

/** Reads only the ids, to keep the list of closed banners short. */
const OFFER_BANNER_FILE = 'server/utils/site/dismissed-offers.ts'

/** They count what an offer has cost and stop it, and never open one. */
const OFFER_SPENDING_FILES = [
  'server/utils/site/offer-spending.ts',
  'server/utils/site/offer-stop.ts',
  'server/utils/site/owner-emails.ts',
  'server/utils/site/spending.ts',
]

const SCHEMA_FILES = new Set([
  'server/db/schemas/keys.ts',
  'server/db/schemas/organization-keys.ts',
  'server/db/schemas/site-keys.ts',
  'server/db/schemas/site-offers.ts',
  'server/db/relations.ts',
])

/** The only callers that may skip the check of the membership. */
const END_WORK_CALLERS = [
  'server/utils/research/cancel.ts',
  'server/utils/voice-chat/calls.ts',
]

/** Deletes the copies of skills in the workspace of an organization. */
const ORGANIZATION_END_WORK_CALLER
  = 'server/utils/skills/organization-copies.ts'

/** The admin pages of the site. No request of a person may be here. */
const SITE_KEY_READERS = [
  'server/utils/site/offer-models.ts',
  'server/api/v1/admin/site-keys/[provider]/index.get.ts',
  'server/api/v1/admin/site-keys/check/index.post.ts',
]

/**
 * The files outside the resolver that may touch the `keys` table, and why.
 * None of them picks a key for a request, and none may decrypt one. A new
 * file here needs a review: a feature that uses a key calls the resolver.
 */
const TABLE_EXCEPTIONS: ReadonlyMap<string, string> = new Map([
  [OWN_CLIENT_FILE, 'saves and deletes the Google OAuth client of a user'],
  ['server/utils/admin/users-queries.ts', 'names the providers of a user'],
  ['server/utils/analytics/key-provider-stats.ts', 'counts the saved keys'],
])

const TABLE_PATTERNS = [
  /\bquery\??\.keys\b/,
  /\bquery\??\.?\[['"`]keys['"`]\]/,
  /\bquery\s*\n\s*\??\.keys\b/,
  /\bschema\.keys\b/,
  /\{[^{}]*\bkeys\b[^{}]*\}\s*=\s*schema\b/,
  /\{[^{}]*\bkeys\b[^{}]*\}\s*=\s*[\w.()]+\.query\b/,
  /import\s*(?:type\s*)?\{[^}]*\bkeys\b[^}]*\}\s*from\s*['"][^'"]*db\/schema/,
  /db\/schemas\/keys['"]/,
  /\bwith:\s*\{[^}]*\bkeys?:/,
  /\b(?:from|join|into|update)\s+["`]?keys\b["`]?\s*(?:\(|set\b|where\b|as\b|on\b|["'`;)]|$)/im,
]

const ORGANIZATION_TABLE_PATTERN = /\borganization(?:Keys|_keys)\b/

const SITE_TABLE_PATTERN = /\bsite(?:Keys|_keys)\b/

const DECRYPT_PATTERN = /\b(?:use)?[dD]ecryptText\b/

function listSources(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = join(directory, name)

    if (name === 'node_modules' || name === 'dist') {
      return []
    }

    if (statSync(path).isDirectory()) {
      return listSources(path)
    }

    return /\.(?:ts|mts|mjs|js)$/.test(path) ? [path] : []
  })
}

function readsKeysTable(source: string): boolean {
  return TABLE_PATTERNS.some(pattern => pattern.test(source))
}

const sources = SOURCE_DIRECTORIES
  .flatMap(directory => listSources(join(ROOT, directory)))
  .map((path) => {
    return {
      path: relative(ROOT, path),
      source: readFileSync(path, 'utf8'),
    }
  })

const tableFiles = sources.filter(({ path, source }) => {
  return !SCHEMA_FILES.has(path) && readsKeysTable(source)
})

describe('Keys table boundary', () => {
  it('touches the table only in the resolver and the named exceptions', () => {
    const others = tableFiles
      .map(({ path }) => path)
      .filter(path => !path.startsWith(PROFILE_ROUTES))
      .sort()

    expect(others).toEqual([
      ...TABLE_EXCEPTIONS.keys(),
      RESOLVER_FILE,
    ].sort())
  })

  it('decrypts a saved key only in the resolver', () => {
    const decrypting = tableFiles
      .filter(({ source }) => DECRYPT_PATTERN.test(source))
      .map(({ path }) => path)

    expect(decrypting).toEqual([RESOLVER_FILE])
  })

  it('keeps the profile routes, which manage the own keys, off decryption',
    () => {
      const routes = sources.filter(({ path }) => {
        return path.startsWith(PROFILE_ROUTES)
      })

      expect(routes.length).toBeGreaterThan(30)
      expect(routes.filter(({ source }) => DECRYPT_PATTERN.test(source)))
        .toEqual([])
    })

  it('reads no key value for the statistics and the admin panel', () => {
    const reading = sources
      .filter(({ path }) => {
        return TABLE_EXCEPTIONS.has(path) && path !== OWN_CLIENT_FILE
      })
      .filter(({ source }) => /keys\.apiKey|apiKey:/.test(source))
      .map(({ path }) => path)

    expect(reading).toEqual([])
  })

  it('touches the keys of organizations only in the resolver and the store',
    () => {
      const files = sources
        .filter(({ path, source }) => {
          return !SCHEMA_FILES.has(path)
            && ORGANIZATION_TABLE_PATTERN.test(source)
        })

      expect(files.map(({ path }) => path).sort())
        .toEqual([ORGANIZATION_STORE_FILE, RESOLVER_FILE])
      expect(files
        .filter(({ source }) => DECRYPT_PATTERN.test(source))
        .map(({ path }) => path)).toEqual([RESOLVER_FILE])
    })

  it('reads the keys of the site only for their admin page', () => {
    const files = sources
      .filter(({ path, source }) => {
        return !SCHEMA_FILES.has(path) && SITE_TABLE_PATTERN.test(source)
      })
    const readers = sources
      .filter(({ source }) => source.includes('readSiteKeyForAdmin('))
      .map(({ path }) => path)

    expect(files.map(({ path }) => path).sort())
      .toEqual([RESOLVER_FILE, SITE_STORE_FILE].sort())
    expect(files
      .filter(({ source }) => DECRYPT_PATTERN.test(source))
      .map(({ path }) => path)).toEqual([RESOLVER_FILE])
    expect(readers.sort()).toEqual([RESOLVER_FILE, ...SITE_KEY_READERS].sort())
  })

  it('opens the keys of the site only in one function', () => {
    const setters = sources
      .filter(({ source }) => /\bsiteService(?::(?! undefined)|\s*=[^=])/.test(
        source.replace(/siteService\?: FreeAccessService/, ''),
      ))
      .map(({ path }) => path)

    expect(setters).toEqual([FREE_ACCESS_FILE])
  })

  it('uses the keys of the site only where a service is wired', () => {
    const callers = sources
      .filter(({ path, source }) => {
        return path !== FREE_ACCESS_FILE && source.includes('withSiteKeys(')
      })
      .map(({ path }) => path)

    expect(callers.sort()).toEqual([
      'server/api/v1/chats/[slug]/index.post.ts',
      'server/api/v1/chats/[slug]/title.patch.ts',
      'server/api/v1/chats/new/index.put.ts',
      'server/utils/site/free-gateway-models.ts',
    ])
  })

  it('lists the models of a gateway with the key of the site only for admins',
    () => {
      const callers = sources
        .filter(({ path, source }) => {
          return path !== 'server/utils/site/offer-models.ts'
            && /\b(?:listOfferableModels|assertOfferableModels)\(/.test(source)
        })
        .map(({ path }) => path)

      expect(callers.length).toBe(3)
      expect(callers.filter((path) => {
        return !path.startsWith('server/api/v1/admin/free-access/')
      })).toEqual([])
    })

  it('reads the offers only to choose a key and for their admin page', () => {
    const files = sources
      .filter(({ path, source }) => {
        return !SCHEMA_FILES.has(path)
          && /\bsite(?:Offers|OfferItems|_offers|_offer_items)\b/.test(source)
      })
      .map(({ path }) => path)

    expect(files.sort()).toEqual([
      OFFER_STORE_FILE,
      OFFER_BANNER_FILE,
      RESOLVER_FILE,
      ...OFFER_SPENDING_FILES,
    ].sort())
  })

  it('names the model of each request of a provider and a gateway', () => {
    const files = sources.filter(({ path, source }) => {
      return /^server\/utils\/(?:providers|gateways)\//.test(path)
        && source.includes('meterLanguageModel(')
    })

    expect(files.length).toBeGreaterThanOrEqual(10)

    for (const { path, source } of files) {
      expect(source, path).toMatch(/resolveKey\(\{[^}]*\bmodelId|resolveQwenKey\(scope, \{\s*modelId/)
    }
  })

  it('skips the membership only to end work that is running', () => {
    const callers = sources
      .filter(({ source }) => source.includes('readApiKeyToEndWork('))
      .map(({ path }) => path)
      .sort()

    const organizationCallers = sources
      .filter(({ source }) => source.includes('readOrganizationKeyToEndWork('))
      .map(({ path }) => path)
      .sort()

    expect(callers).toEqual([RESOLVER_FILE, ...END_WORK_CALLERS].sort())
    expect(organizationCallers)
      .toEqual([RESOLVER_FILE, ORGANIZATION_END_WORK_CALLER].sort())
  })

  it('counts a request under the model that answers it', () => {
    const directory = 'server/utils/providers'
    const calls = readdirSync(join(ROOT, directory)).flatMap((name) => {
      const source = readFileSync(join(ROOT, directory, name), 'utf8')

      return [...source.matchAll(
        /meterLanguageModel\(\s*[\w.]+\((\w+)\)[^}]*?\bmodelId(?:: (\w+))?,/g,
      )].map(([, built, counted = 'modelId']) => ({ name, built, counted }))
    })

    expect(calls.length).toBeGreaterThanOrEqual(8)
    expect(calls.filter(({ built, counted }) => built !== counted)).toEqual([])
  })

  it('gives the Google OAuth client only to its own file', () => {
    const callers = sources
      .filter(({ source }) => source.includes('resolveGoogleOAuthClient('))
      .map(({ path }) => path)
      .sort()

    expect(callers).toEqual([OWN_CLIENT_FILE, RESOLVER_FILE])
  })

  it.each([
    'await db.query.keys.findFirst({ where: { userId } })',
    'await useDb().query\n  .keys.findMany({})',
    'await db.query[\'keys\'].findMany({})',
    'await db.select().from(schema.keys)',
    'const { keys } = schema',
    'const { keys } = db.query',
    'import { keys } from \'~~/server/db/schema\'',
    'import { keys } from \'~~/server/db/schemas/keys\'',
    'await db.query.users.findFirst({ with: { keys: true } })',
    'sql`SELECT api_key FROM keys WHERE user_id = 1`',
    'env.DB.prepare(\'select api_key from "keys" where id = 1\')',
  ])('notices %s', (source) => {
    expect(readsKeysTable(source)).toBe(true)
  })

  it.each([
    'const names = Object.keys(value)',
    'attributes: { keys: { provider } }',
    'await resolveKey({ scope, provider: \'openai\' })',
    'const { keys } = await response.json()',
  ])('ignores %s', (source) => {
    expect(readsKeysTable(source)).toBe(false)
  })
})
