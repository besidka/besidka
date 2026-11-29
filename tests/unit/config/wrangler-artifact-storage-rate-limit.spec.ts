import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

interface RateLimitBinding {
  name: string
  namespace_id: string
  simple: { limit: number, period: number }
}

interface WranglerBlock {
  ratelimits?: RateLimitBinding[]
}

const WRANGLER_CONFIG_PATH = resolve(
  import.meta.dirname,
  '../../../wrangler.jsonc',
)

function parseWranglerConfig(): WranglerBlock & {
  env: Record<string, WranglerBlock & {
    previews?: WranglerBlock
  }>
} {
  const raw = readFileSync(WRANGLER_CONFIG_PATH, 'utf-8')
  const withoutComments = raw
    .split('\n')
    .filter(line => !line.trim().startsWith('//'))
    .join('\n')

  return JSON.parse(withoutComments)
}

function artifactStorageLimiter(block: WranglerBlock | undefined) {
  return block?.ratelimits?.find((binding) => {
    return binding.name === 'ARTIFACT_STORAGE_RATE_LIMITER'
  })
}

describe('ARTIFACT_STORAGE_RATE_LIMITER binding', () => {
  const config = parseWranglerConfig()

  it('allows 120 requests per 60 seconds at the top level', () => {
    expect(artifactStorageLimiter(config)).toMatchObject({
      simple: { limit: 120, period: 60 },
    })
  })

  it('is declared in the production environment and its previews', () => {
    const production = config.env.production!

    expect(artifactStorageLimiter(production)).toMatchObject({
      simple: { limit: 120, period: 60 },
    })
    expect(artifactStorageLimiter(production.previews)).toMatchObject({
      simple: { limit: 120, period: 60 },
    })
  })
})
