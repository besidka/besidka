import { beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveModelPricePerMillion } from '~~/server/utils/ai/model-price'
import { personalKeyScope } from '~~/server/utils/keys/resolver'

const mocks = vi.hoisted(() => ({
  getModel: vi.fn(),
  getCachedGatewayCatalog: vi.fn(),
  getCachedCloudflareGatewayCatalog: vi.fn(),
  getCloudflareGatewayCredentials: vi.fn(),
}))

vi.mock('#shared/utils/model', () => ({ getModel: mocks.getModel }))

vi.mock('~~/server/utils/gateways/catalog', () => ({
  findGatewayCatalogModel: async (
    load: () => Promise<{ id: string }[]>,
    modelId: string,
  ) => {
    return (await load()).find((model) => {
      return model.id === modelId
    }) ?? null
  },
  getCachedGatewayCatalog: mocks.getCachedGatewayCatalog,
  getCachedCloudflareGatewayCatalog: mocks.getCachedCloudflareGatewayCatalog,
}))

vi.mock('~~/server/utils/gateways/cloudflare', () => ({
  getCloudflareGatewayCredentials: mocks.getCloudflareGatewayCredentials,
}))

const catalog = [{
  id: 'vendor/model',
  pricing: { input: '0.000002', output: '0.00001' },
}, {
  id: 'vendor/no-price',
}]

const scope = personalKeyScope(1)

describe('resolveModelPricePerMillion', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('reads the price of a direct model', async () => {
    mocks.getModel.mockReturnValue({
      model: { price: { tokens: 1_000_000, input: '$0.30', output: '$1.20' } },
    })

    await expect(resolveModelPricePerMillion(scope, {
      gatewayId: null,
      modelId: 'model',
    })).resolves.toEqual({ input: 0.3, output: 1.2 })
  })

  it('has no price for an unknown direct model', async () => {
    mocks.getModel.mockReturnValue({ model: null })

    await expect(resolveModelPricePerMillion(scope, {
      gatewayId: null,
      modelId: 'model',
    })).resolves.toBeNull()
  })

  it.each(['openrouter', 'vercel'] as const)(
    'turns the price per token of %s into a price per million',
    async (gatewayId) => {
      mocks.getCachedGatewayCatalog.mockResolvedValue(catalog)

      const price = await resolveModelPricePerMillion(scope, {
        gatewayId,
        modelId: 'vendor/model',
      })

      expect(price?.input).toBeCloseTo(2)
      expect(price?.output).toBeCloseTo(10)
      expect(mocks.getCachedGatewayCatalog).toHaveBeenCalledWith(gatewayId)
    },
  )

  it('has no price when the catalog names none', async () => {
    mocks.getCachedGatewayCatalog.mockResolvedValue(catalog)

    await expect(resolveModelPricePerMillion(scope, {
      gatewayId: 'openrouter',
      modelId: 'vendor/no-price',
    })).resolves.toBeNull()
  })

  it('has no Cloudflare price without the credentials', async () => {
    mocks.getCloudflareGatewayCredentials.mockResolvedValue(null)

    await expect(resolveModelPricePerMillion(scope, {
      gatewayId: 'cloudflare',
      modelId: 'vendor/model',
    })).resolves.toBeNull()
    expect(mocks.getCachedCloudflareGatewayCatalog).not.toHaveBeenCalled()
  })
})
