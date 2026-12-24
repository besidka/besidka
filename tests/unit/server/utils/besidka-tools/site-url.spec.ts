import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BesidkaToolContext } from '~~/server/utils/besidka-tools/types'
import { resolveBesidkaToolSiteUrl } from '~~/server/utils/besidka-tools/site-url'
import { buildMcpArtifactContext } from '~~/server/utils/mcp/private/artifact-context'
import { buildMcpConnectorContext } from '~~/server/utils/mcp/private/connector-context'
import { buildMcpSkillContext } from '~~/server/utils/mcp/private/skill-context'

const CONFIGURED = 'https://besidka.com'
const PREVIEW = 'https://pr-1015-besidka.chernenko.workers.dev'

vi.mock('~~/server/utils/mcp/auth', () => {
  return { resolveMcpSiteUrl: () => 'https://besidka.com' }
})

vi.mock('~~/server/utils/artifacts/blob-store', () => {
  return { useArtifactBlobStore: () => ({}) }
})

function createContext(siteUrl?: string): BesidkaToolContext {
  return {
    userId: 42,
    clientId: 'client-abc',
    scopes: [],
    db: {} as BesidkaToolContext['db'],
    logger: { set: vi.fn() } as unknown as BesidkaToolContext['logger'],
    log: vi.fn(),
    siteUrl,
  }
}

describe('resolveBesidkaToolSiteUrl', () => {
  beforeEach(() => {
    vi.stubGlobal('useKV', () => ({}))
    vi.stubGlobal('useFileStorage', () => ({}))
  })

  it('uses the site the user is on', () => {
    expect(resolveBesidkaToolSiteUrl(createContext(PREVIEW)))
      .toBe(PREVIEW)
  })

  it('falls back to the configured base URL', () => {
    expect(resolveBesidkaToolSiteUrl(createContext())).toBe(CONFIGURED)
    expect(resolveBesidkaToolSiteUrl(createContext('')))
      .toBe(CONFIGURED)
  })

  it.each([
    ['skill', buildMcpSkillContext],
    ['connector', buildMcpConnectorContext],
    ['artifact', buildMcpArtifactContext],
  ])('gives the %s links the site the user is on', (_name, buildContext) => {
    expect(buildContext(createContext(PREVIEW)).siteUrl).toBe(PREVIEW)
    expect(buildContext(createContext()).siteUrl).toBe(CONFIGURED)
  })
})
