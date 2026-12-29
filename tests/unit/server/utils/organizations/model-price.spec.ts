import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ToolSwitchKey } from '#shared/utils/tool-switches'
import { withGatewayPrice } from '~~/server/utils/organizations/model-price'

const mocks = vi.hoisted(() => ({ catalog: vi.fn() }))

vi.mock('~~/server/utils/gateways/catalog', async (importOriginal) => {
  return {
    ...await importOriginal<
      typeof import('~~/server/utils/gateways/catalog')
    >(),
    getCachedGatewayCatalog: mocks.catalog,
  }
})

function read(
  modelId: string,
  offTools: ToolSwitchKey[],
  highestPrice: '$$' | null = null,
) {
  return withGatewayPrice(
    {
      organizationName: 'Acme', highestPrice, offTools: new Set(offTools),
    } as never,
    { gatewayId: 'openrouter', modelId },
    {} as never,
  )
}

describe('withGatewayPrice', () => {
  beforeEach(() => {
    mocks.catalog.mockReset()
    mocks.catalog.mockResolvedValue([
      { id: 'vendor/painter', name: 'Painter', supportsImageGeneration: true },
      { id: 'vendor/writer', name: 'Writer' },
    ])
  })

  it('does not read the list when nothing depends on it', async () => {
    const model = { gatewayId: 'openrouter', modelId: 'vendor/writer' }

    expect(await read('vendor/writer', [])).toEqual(model)
    expect(mocks.catalog).not.toHaveBeenCalled()
  })

  it.each([
    'image-generation', 'web-search', 'high-reasoning',
  ] as const)('gives the entry of the list while %s is off', async (key) => {
    const readListed = async (modelId: string) => {
      return (await read(modelId, [key])).listed
    }

    expect(await readListed('vendor/painter'))
      .toMatchObject({ supportsImageGeneration: true })
    expect(await readListed('vendor/writer')).toMatchObject({ name: 'Writer' })
    expect(await readListed('vendor/gone')).toBeNull()
  })

  it.each([
    ['image generation is off', ['image-generation'] as const, null],
    ['there is a highest price', [] as const, '$$' as const],
  ])('answers 502 without the list when %s', async (_name, off, price) => {
    mocks.catalog.mockRejectedValue(new Error('offline'))

    await expect(read('vendor/writer', [...off], price)).rejects
      .toMatchObject({
        status: 502, message: 'Could not check vendor/writer',
      })
  })
})
