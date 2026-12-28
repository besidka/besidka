import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  organizationKeyScope,
  personalKeyScope,
} from '~~/server/utils/keys/resolver'

async function importGatewaysIndex() {
  return await import('../../../../server/utils/gateways/index')
}

describe('keyProviderIdForGateway', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('maps GatewayId values to their keys.provider enum values', async () => {
    const { keyProviderIdForGateway } = await importGatewaysIndex()

    expect(keyProviderIdForGateway('vercel')).toBe('vercel-gateway')
    expect(keyProviderIdForGateway('openrouter')).toBe('openrouter')
    expect(keyProviderIdForGateway('cloudflare')).toBe('cloudflare-gateway')
  })
})

describe('readOpenRouterCost', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('reads a numeric cost from OpenRouter provider metadata', async () => {
    const { readOpenRouterCost } = await importGatewaysIndex()

    expect(readOpenRouterCost({
      openrouter: { usage: { cost: 0.0042 } },
    } as any)).toBe(0.0042)
  })

  it('returns undefined when the metadata is absent or shaped unexpectedly', async () => {
    const { readOpenRouterCost } = await importGatewaysIndex()

    expect(readOpenRouterCost(undefined)).toBeUndefined()
    expect(readOpenRouterCost({} as any)).toBeUndefined()
    expect(readOpenRouterCost({
      openrouter: { usage: { cost: 'not-a-number' } },
    } as any)).toBeUndefined()
    expect(readOpenRouterCost({
      gateway: { generationId: 'gen_123' },
    } as any)).toBeUndefined()
  })
})

describe('readVercelGatewayCost', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  /**
   * The metadata shape here is copied verbatim from a live Vercel AI Gateway
   * response on a `perplexitySearch()` send — the turn where the figures
   * diverge. `cost` is the one that matched the async
   * `getGenerationInfo().totalCost` of `0.00522065`; `inferenceCost` is the
   * token-only subset and would silently drop the search fee.
   */
  it('parses the decimal-string `cost`, the field that matches '
    + 'getGenerationInfo().totalCost', async () => {
    const { readVercelGatewayCost } = await importGatewaysIndex()

    expect(readVercelGatewayCost({
      gateway: {
        cost: '0.00522065',
        marketCost: '0.00522065',
        surchargeCost: '0',
        gatewayCost: '0.00522065',
        inferenceCost: '0.00022065',
        generationId: 'gen_abc',
      },
    })).toBe(0.00522065)
  })

  it('accepts a numeric cost too, in case the field stops being a string',
    async () => {
      const { readVercelGatewayCost } = await importGatewaysIndex()

      expect(readVercelGatewayCost({
        gateway: { cost: 0.25 },
      })).toBe(0.25)
    })

  it('returns undefined rather than 0 for a missing or unparseable cost',
    async () => {
      const { readVercelGatewayCost } = await importGatewaysIndex()

      expect(readVercelGatewayCost(undefined)).toBeUndefined()
      expect(readVercelGatewayCost({})).toBeUndefined()
      expect(readVercelGatewayCost({ gateway: {} })).toBeUndefined()
      expect(readVercelGatewayCost({
        gateway: { cost: 'n/a' },
      })).toBeUndefined()
      expect(readVercelGatewayCost({
        gateway: { cost: '' },
      })).toBeUndefined()
      expect(readVercelGatewayCost({
        gateway: { cost: '   ' },
      })).toBeUndefined()
      expect(readVercelGatewayCost({
        gateway: { cost: Number.NaN },
      })).toBeUndefined()
      expect(readVercelGatewayCost({
        gateway: { generationId: 'gen_abc' },
      })).toBeUndefined()
      expect(readVercelGatewayCost({
        openrouter: { usage: { cost: 1 } },
      })).toBeUndefined()
    })

  it('reads a genuine zero cost as 0, not as unknown', async () => {
    const { readVercelGatewayCost } = await importGatewaysIndex()

    expect(readVercelGatewayCost({ gateway: { cost: '0' } })).toBe(0)
  })
})

describe('readVercelGenerationId', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('reads a string generation id from Vercel gateway provider metadata', async () => {
    const { readVercelGenerationId } = await importGatewaysIndex()

    expect(readVercelGenerationId({
      gateway: { generationId: 'gen_abc' },
    } as any)).toBe('gen_abc')
  })

  it('returns undefined when the metadata is absent or shaped unexpectedly', async () => {
    const { readVercelGenerationId } = await importGatewaysIndex()

    expect(readVercelGenerationId(undefined)).toBeUndefined()
    expect(readVercelGenerationId({} as any)).toBeUndefined()
    expect(readVercelGenerationId({
      gateway: { generationId: 42 },
    } as any)).toBeUndefined()
    expect(readVercelGenerationId({
      openrouter: { usage: { cost: 1 } },
    } as any)).toBeUndefined()
  })
})

describe('useGateway dispatch', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
  })

  it('dispatches to the Vercel builder for the vercel gateway id', async () => {
    const vercelResult = { instance: {}, tools: {}, providerOptions: {} }

    vi.doMock('../../../../server/utils/gateways/vercel', () => ({
      useVercelGateway: vi.fn(async () => vercelResult),
    }))
    vi.doMock('../../../../server/utils/gateways/openrouter', () => ({
      useOpenRouterGateway: vi.fn(async () => {
        throw new Error('must not be called')
      }),
    }))

    const { useGateway } = await importGatewaysIndex()
    const result = await useGateway(
      'vercel',
      personalKeyScope(1),
      'openai/gpt-4o',
      [],
      'off',
    )

    expect(result).toBe(vercelResult)
  })

  it('dispatches to the OpenRouter builder for the openrouter gateway id', async () => {
    const openRouterResult = { instance: {}, tools: {}, providerOptions: {} }

    vi.doMock('../../../../server/utils/gateways/vercel', () => ({
      useVercelGateway: vi.fn(async () => {
        throw new Error('must not be called')
      }),
    }))
    vi.doMock('../../../../server/utils/gateways/openrouter', () => ({
      useOpenRouterGateway: vi.fn(async () => openRouterResult),
    }))
    vi.doMock('../../../../server/utils/gateways/cloudflare', () => ({
      useCloudflareGateway: vi.fn(async () => {
        throw new Error('must not be called')
      }),
    }))

    const { useGateway } = await importGatewaysIndex()
    const result = await useGateway(
      'openrouter',
      personalKeyScope(1),
      'anthropic/claude-opus-5',
      [],
      'off',
    )

    expect(result).toBe(openRouterResult)
  })

  it('dispatches to the Cloudflare builder for the cloudflare gateway id', async () => {
    const cloudflareResult = { instance: {}, tools: {}, providerOptions: {} }

    vi.doMock('../../../../server/utils/gateways/vercel', () => ({
      useVercelGateway: vi.fn(async () => {
        throw new Error('must not be called')
      }),
    }))
    vi.doMock('../../../../server/utils/gateways/openrouter', () => ({
      useOpenRouterGateway: vi.fn(async () => {
        throw new Error('must not be called')
      }),
    }))
    vi.doMock('../../../../server/utils/gateways/cloudflare', () => ({
      useCloudflareGateway: vi.fn(async () => cloudflareResult),
    }))

    const { useGateway } = await importGatewaysIndex()
    const result = await useGateway(
      'cloudflare',
      personalKeyScope(1),
      'llama-3.3-70b',
      [],
      'off',
    )

    expect(result).toBe(cloudflareResult)
  })

  it('ignores requestedTools for the cloudflare gateway, which has no '
    + 'tool it could wire', async () => {
    const cloudflareGatewayMock = vi.fn(async () => ({
      instance: {},
      tools: {},
      providerOptions: {},
    }))

    vi.doMock('../../../../server/utils/gateways/vercel', () => ({
      useVercelGateway: vi.fn(async () => {
        throw new Error('must not be called')
      }),
    }))
    vi.doMock('../../../../server/utils/gateways/openrouter', () => ({
      useOpenRouterGateway: vi.fn(async () => {
        throw new Error('must not be called')
      }),
    }))
    vi.doMock('../../../../server/utils/gateways/cloudflare', () => ({
      useCloudflareGateway: cloudflareGatewayMock,
    }))

    const { useGateway } = await importGatewaysIndex()

    await useGateway(
      'cloudflare',
      personalKeyScope(1),
      'llama-3.3-70b',
      ['web_search'],
      'high',
    )

    expect(cloudflareGatewayMock).toHaveBeenCalledWith(
      personalKeyScope(1),
      'llama-3.3-70b',
      undefined,
      { offTools: new Set() },
    )
  })

  it('threads requestedReasoning into the Vercel builder', async () => {
    const vercelGatewayMock = vi.fn(async () => ({
      instance: {},
      tools: {},
      providerOptions: {},
    }))

    vi.doMock('../../../../server/utils/gateways/vercel', () => ({
      useVercelGateway: vercelGatewayMock,
    }))
    vi.doMock('../../../../server/utils/gateways/openrouter', () => ({
      useOpenRouterGateway: vi.fn(async () => {
        throw new Error('must not be called')
      }),
    }))

    const { useGateway } = await importGatewaysIndex()

    await useGateway('vercel', personalKeyScope(1), 'openai/gpt-4o', [], 'medium')

    expect(vercelGatewayMock).toHaveBeenCalledWith(
      personalKeyScope(1),
      'openai/gpt-4o',
      [],
      'medium',
      undefined,
      { offTools: new Set() },
    )
  })

  it('reads what the organization of the key turned off', async () => {
    const vercelGatewayMock = vi.fn(async () => ({}))
    const row = {
      name: 'Acme',
      featureRules: { 'high-reasoning': 'off' },
      allowedModels: null,
      providerRules: null,
      highestModelPrice: null,
      allowsMemberKeys: true,
      siteFeatureRules: null,
      suspendedAt: null,
    }
    const query = {
      from: () => query,
      where: () => query,
      limit: vi.fn(async () => [row]),
    }

    vi.stubGlobal('useDb', () => ({ select: () => query }))
    vi.doMock('../../../../server/utils/gateways/vercel', () => ({
      useVercelGateway: vercelGatewayMock,
    }))

    const { useGateway } = await importGatewaysIndex()
    const scope = organizationKeyScope(1, 7)
    const send = async (options = {}) => {
      await useGateway(
        'vercel', scope, 'openai/gpt-4o', [], 'off', undefined, options,
      )

      return vercelGatewayMock.mock.calls.at(-1)?.at(-1)
    }

    expect(await send()).toEqual({ offTools: new Set(['high-reasoning']) })
    expect(await send({ offTools: new Set() }))
      .toEqual({ offTools: new Set() })
    expect(query.limit).toHaveBeenCalledOnce()
  })

  it('threads requestedReasoning into the OpenRouter builder', async () => {
    const openRouterGatewayMock = vi.fn(async () => ({
      instance: {},
      tools: {},
      providerOptions: {},
    }))

    vi.doMock('../../../../server/utils/gateways/vercel', () => ({
      useVercelGateway: vi.fn(async () => {
        throw new Error('must not be called')
      }),
    }))
    vi.doMock('../../../../server/utils/gateways/openrouter', () => ({
      useOpenRouterGateway: openRouterGatewayMock,
    }))

    const { useGateway } = await importGatewaysIndex()
    const logger = { set: vi.fn() }

    await useGateway(
      'openrouter',
      personalKeyScope(1),
      'anthropic/claude-opus-5',
      [],
      'low',
      logger,
    )

    expect(openRouterGatewayMock).toHaveBeenCalledWith(
      personalKeyScope(1),
      'anthropic/claude-opus-5',
      [],
      'low',
      logger,
      { offTools: new Set() },
    )
  })
})
