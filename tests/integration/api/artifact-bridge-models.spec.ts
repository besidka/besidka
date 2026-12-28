import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ARTIFACT_BRIDGE_DAILY_LIMIT,
  ARTIFACT_BRIDGE_HOURLY_LIMIT,
} from '#shared/utils/artifacts'
import {
  createMemoryExtractionTestDb,
  seedKey,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import { createMemoryBlobStore } from '../../setup/helpers/artifacts-store'
import { createGrantedLegalConsentRecord } from '../../setup/fixtures/legal-consent'
import { personalKeyScope } from '~~/server/utils/keys/resolver'
import { toOrganizationPolicy } from '~~/server/utils/organizations/policy'

const mocks = vi.hoisted(() => ({
  featureActive: true,
  requireFeature: vi.fn(),
  logger: { set: vi.fn() },
  sessionUserId: 0,
  gatewayCatalog: vi.fn(),
  cloudflareCatalog: vi.fn(),
  cloudflareCredentials: vi.fn(),
  policy: vi.fn(),
}))

vi.mock('~~/server/utils/gateways/catalog', async (importOriginal) => {
  return {
    ...await importOriginal<
      typeof import('~~/server/utils/gateways/catalog')
    >(),
    getCachedGatewayCatalog: mocks.gatewayCatalog,
    getCachedCloudflareGatewayCatalog: mocks.cloudflareCatalog,
  }
})

vi.mock('~~/server/utils/gateways/cloudflare', async (importOriginal) => {
  return {
    ...await importOriginal<
      typeof import('~~/server/utils/gateways/cloudflare')
    >(),
    getCloudflareGatewayCredentials: mocks.cloudflareCredentials,
  }
})

vi.mock('~~/server/utils/organizations/policy', async (importOriginal) => {
  return {
    ...await importOriginal<
      typeof import('~~/server/utils/organizations/policy')
    >(),
    useOrganizationPolicy: mocks.policy,
  }
})

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { publicIdMockFactory } = await import(
    '../../setup/helpers/public-id-mock'
  )

  return await publicIdMockFactory()
})

vi.mock('~~/server/utils/encryption', () => ({
  useEncryptText: async (plain: string) => `enc:${plain}`,
  useDecryptText: async (encrypted: string) => encrypted.slice(4),
}))

vi.mock('~~/server/utils/features/guards', () => ({
  requireFeature: mocks.requireFeature,
}))

vi.mock('~~/server/utils/logging/request-logger', () => ({
  useRequestLogger: () => mocks.logger,
}))

const { createArtifact, decodeArtifactId } = await import(
  '~~/server/utils/artifacts/store'
)
const { createArtifactShare } = await import(
  '~~/server/utils/artifacts/shares'
)

const GRANTED_TRANSFERS = createGrantedLegalConsentRecord()
  .providerTransferConsents

interface BridgeModelRow {
  id: string
  name: string
  providerId: string
  providerName: string
  gatewayId: string | null
  inputPricePerMillion: number | null
  outputPricePerMillion: number | null
}

async function loadHandler() {
  const module = await import(
    '../../../server/api/v1/artifacts/[id]/bridge.get'
  )

  return module.default as (event: unknown) => Promise<any>
}

function createMemoryKv() {
  const entries = new Map<string, string>()

  return {
    entries,
    get: vi.fn(async (key: string) => {
      return entries.get(key) ?? null
    }),
    put: vi.fn(async (key: string, value: string) => {
      entries.set(key, value)
    }),
  }
}

describe('artifact bridge models API', () => {
  let testDb: MemoryExtractionTestDb
  let kv: ReturnType<typeof createMemoryKv>
  let ownerId: number
  let artifactId: string
  let internalId: number

  async function createArtifactFor(userId: number) {
    const created = await createArtifact({
      db: testDb.db,
      storage: createMemoryBlobStore(),
      userId,
      kind: 'html',
      title: 'Photosynthesis quiz',
      content: '<p>Question 1</p>',
      createdVia: 'chat',
      createdBy: 'model',
    })

    artifactId = created.artifactId
    internalId = decodeArtifactId(artifactId) as number
  }

  async function startAs(
    settings: Parameters<typeof seedUser>[1],
    providers: Array<Parameters<typeof seedKey>[2]>,
  ) {
    ownerId = await seedUser(testDb.db, settings)
    mocks.sessionUserId = ownerId

    for (const provider of providers) {
      await seedKey(testDb.db, ownerId, provider)
    }

    await createArtifactFor(ownerId)
  }

  async function read(id: string = artifactId) {
    const handler = await loadHandler()
    const event = {
      context: {},
      params: { id },
      res: { headers: new Headers() },
    }
    const result = await handler(event)

    return { result, event }
  }

  function providersOf(models: BridgeModelRow[]): string[] {
    return [...new Set(models.map((model) => {
      return model.providerId
    }))]
  }

  beforeEach(() => {
    testDb = createMemoryExtractionTestDb()
    kv = createMemoryKv()
    mocks.featureActive = true
    mocks.requireFeature.mockReset()
    mocks.requireFeature.mockImplementation(async () => {
      if (!mocks.featureActive) {
        throw Object.assign(new Error('Not found'), { status: 404 })
      }

      return { active: true }
    })
    mocks.logger.set.mockReset()
    mocks.gatewayCatalog.mockReset()
    mocks.gatewayCatalog.mockResolvedValue([])
    mocks.cloudflareCatalog.mockReset()
    mocks.cloudflareCatalog.mockResolvedValue([])
    mocks.cloudflareCredentials.mockReset()
    mocks.cloudflareCredentials.mockResolvedValue(null)
    mocks.policy.mockReset()
    mocks.policy.mockResolvedValue(null)

    vi.stubGlobal('useDb', () => testDb.db)
    vi.stubGlobal('useKV', () => kv)
    vi.stubGlobal('useUserSession', async () => {
      return mocks.sessionUserId
        ? { user: { id: String(mocks.sessionUserId) } }
        : null
    })
    vi.stubGlobal('useUnauthorizedError', () => {
      throw Object.assign(new Error('Unauthorized'), { status: 401 })
    })
    vi.stubGlobal('getRouterParams', (event: { params: unknown }) => {
      return event.params
    })
    vi.stubGlobal('getRequestHeader', (_event: unknown, name: string) => {
      return name === 'content-length' ? '100' : undefined
    })
  })

  afterEach(() => {
    testDb.close()
    vi.unstubAllGlobals()
  })

  describe('feature flag and access', () => {
    it('answers 404 when artifacts.llm-bridge is off', async () => {
      await startAs({}, ['openai'])
      mocks.featureActive = false

      await expect(read()).rejects.toMatchObject({ status: 404 })
      expect(mocks.requireFeature).toHaveBeenCalledWith(
        expect.anything(),
        'artifacts.llm-bridge',
        null,
        { active: false },
      )
    })

    it('answers 401 without a session', async () => {
      await startAs({}, ['openai'])
      mocks.sessionUserId = 0

      await expect(read()).rejects.toMatchObject({ status: 401 })
    })

    it('answers 404 for a viewer who does not own the artifact',
      async () => {
        await startAs({}, ['openai'])

        const strangerId = await seedUser(testDb.db)

        await seedKey(testDb.db, strangerId, 'openai')
        mocks.sessionUserId = strangerId

        await expect(read()).rejects.toMatchObject({ status: 404 })
      })

    it('answers 404 for a stranger holding a valid public link token',
      async () => {
        await startAs({}, ['openai'])

        const created = await createArtifactShare({
          db: testDb.db,
          userId: ownerId,
          artifactId,
          expiresAt: null,
          pinnedVersion: null,
          createdVia: 'ui',
          baseUrl: 'https://besidka.test',
        })
        const strangerId = await seedUser(testDb.db)

        await seedKey(testDb.db, strangerId, 'openai')
        mocks.sessionUserId = strangerId
        vi.stubGlobal('getRequestHeader', (
          _event: unknown,
          name: string,
        ) => {
          if (name === 'content-length') {
            return '100'
          }

          return name === 'x-besidka-artifact-share'
            ? created.token
            : undefined
        })

        await expect(read()).rejects.toMatchObject({ status: 404 })
      })

    it('answers 403 with the legal-consent reason without legal consent',
      async () => {
        await startAs(null, ['openai'])

        await expect(read()).rejects.toMatchObject({
          status: 403,
          data: { reason: 'legal-consent' },
        })
      })

    it('answers 403 for a user whose settings row has no consent',
      async () => {
        await startAs({
          termsAcceptedAt: null,
          termsVersion: null,
          ageConfirmedAt: null,
          sensitiveContentConsentAt: null,
          sensitiveContentConsentVersion: null,
        }, ['openai'])

        await expect(read()).rejects.toMatchObject({
          status: 403,
          data: { reason: 'legal-consent' },
        })
      })

    it('does not read the remaining calls before the consent check',
      async () => {
        await startAs(null, ['openai'])

        await expect(read()).rejects.toBeDefined()
        expect(kv.get).not.toHaveBeenCalled()
      })

    it('sends a private no-store header', async () => {
      await startAs({}, ['openai'])

      const { event } = await read()

      expect(event.res.headers.get('Cache-Control'))
        .toBe('private, no-store')
    })
  })

  describe('models', () => {
    it('lists the direct providers the viewer has a key for', async () => {
      await startAs({}, ['openai', 'anthropic'])

      const { result } = await read()

      expect(providersOf(result.models)).toEqual(['openai', 'anthropic'])
      expect(mocks.gatewayCatalog).not.toHaveBeenCalled()
      expect(mocks.cloudflareCredentials).not.toHaveBeenCalled()
    })

    it('answers an empty list and no default without any key', async () => {
      await startAs({}, [])

      const { result } = await read()

      expect(result.models).toEqual([])
      expect(result.defaultModelId).toBeNull()
    })

    it('leaves out providers whose transfer is not consented', async () => {
      await startAs({}, ['openai', 'deepseek', 'moonshotai', 'qwen'])

      const { result } = await read()

      expect(providersOf(result.models)).toEqual(['openai'])
    })

    it('adds a transfer provider once its consent exists', async () => {
      await startAs(
        { providerTransferConsents: GRANTED_TRANSFERS },
        ['openai', 'deepseek', 'moonshotai', 'qwen'],
      )

      const { result } = await read()

      expect(providersOf(result.models)).toEqual([
        'openai',
        'qwen',
        'deepseek',
        'moonshotai',
      ])
    })

    it('leaves out a provider whose consent was withdrawn', async () => {
      await startAs(
        {
          providerTransferConsents: {
            deepseek: { consentedAt: 1000, withdrawnAt: 2000 },
          },
        },
        ['openai', 'deepseek'],
      )

      const { result } = await read()

      expect(providersOf(result.models)).toEqual(['openai'])
    })

    it('leaves out image, retired and deep research models', async () => {
      await startAs({}, ['openai', 'google'])

      const { result } = await read()
      const ids = result.models.map((model: BridgeModelRow) => {
        return model.id
      })

      expect(ids).toContain('gpt-6-luna')
      expect(ids).not.toContain('gpt-image-2')
      expect(ids).not.toContain('o4-mini')
      expect(ids).not.toContain('deep-research-preview-04-2026')
    })

    it('describes each model with names and published prices', async () => {
      await startAs({}, ['openai'])

      const { result } = await read()
      const luna = result.models.find((model: BridgeModelRow) => {
        return model.id === 'gpt-6-luna'
      })

      expect(luna).toEqual({
        id: 'gpt-6-luna',
        name: expect.any(String),
        providerId: 'openai',
        providerName: 'OpenAI',
        gatewayId: null,
        inputPricePerMillion: 0.1,
        outputPricePerMillion: 0.5,
      })
    })

    it('never exposes a key or the key provider ids', async () => {
      await startAs({}, ['openai', 'vercel-gateway'])

      const { result } = await read()
      const text = JSON.stringify(result)

      expect(text).not.toContain('encrypted')
      expect(text).not.toContain('vercel-gateway')
    })
  })

  describe('gateway models (BES-740)', () => {
    const HAIKU = {
      id: 'anthropic/claude-haiku-5-5',
      name: 'Claude Haiku 5.5',
      pricing: { input: '0.0000001', output: '0.0000005' },
      modalities: { input: ['text'], output: ['text'] },
    }
    const DEEPSEEK = {
      id: 'deepseek/deepseek-flash',
      name: 'DeepSeek Flash',
      modalities: { input: ['text'], output: ['text'] },
    }
    const PAINTER = {
      id: 'openai/painter',
      name: 'Painter',
      modalities: { input: ['text'], output: ['image'] },
    }

    function gatewayModels(result: { models: BridgeModelRow[] }) {
      return result.models.filter((model) => {
        return model.gatewayId !== null
      })
    }

    it('lists them after the direct models, with the gateway prices',
      async () => {
        await startAs({}, ['openrouter', 'openai'])
        mocks.gatewayCatalog.mockResolvedValue([HAIKU])

        const { result } = await read()

        expect(result.models[0].providerId).toBe('openai')
        expect(result.models.at(-1)).toEqual({
          id: HAIKU.id,
          name: HAIKU.name,
          providerId: 'openrouter',
          providerName: 'OpenRouter',
          gatewayId: 'openrouter',
          inputPricePerMillion: expect.closeTo(0.1),
          outputPricePerMillion: expect.closeTo(0.5),
        })
        expect(result.defaultModelId).toBe('gpt-6-luna')
      })

    it('leaves out what costs more than the organization allows, also a '
      + 'batch variant', async () => {
      const opus = {
        ...HAIKU,
        id: 'anthropic/claude-opus',
        name: 'Claude Opus',
        pricing: { input: '0.000005', output: '0.000025' },
      }

      await startAs({}, ['openrouter'])
      mocks.gatewayCatalog.mockResolvedValue([
        HAIKU,
        opus,
        {
          ...opus,
          id: `${opus.id}:batch`,
          pricing: { input: '0.0000025', output: '0.0000125' },
        },
      ])

      expect(gatewayModels((await read()).result)).toHaveLength(3)

      mocks.policy.mockResolvedValue(toOrganizationPolicy({
        name: 'Acme',
        featureRules: null,
        allowedModels: null,
        providerRules: null,
        highestModelPrice: '$$',
        allowsMemberKeys: false,
        siteFeatureRules: null,
        suspendedAt: null,
      }))

      expect(gatewayModels((await read()).result).map(({ id }) => id))
        .toEqual([HAIKU.id])
    })

    it('never picks one as the default', async () => {
      await startAs({}, ['vercel-gateway'])
      mocks.gatewayCatalog.mockResolvedValue([HAIKU])

      const { result } = await read()

      expect(gatewayModels(result)).toHaveLength(1)
      expect(result.defaultModelId).toBeNull()
    })

    it('leaves out image models and makers without a transfer consent',
      async () => {
        await startAs({}, ['openrouter'])
        mocks.gatewayCatalog.mockResolvedValue([HAIKU, DEEPSEEK, PAINTER])

        const { result } = await read()

        expect(gatewayModels(result).map(model => model.id))
          .toEqual([HAIKU.id])
      })

    it('adds a maker once its transfer consent exists', async () => {
      await startAs(
        { providerTransferConsents: GRANTED_TRANSFERS },
        ['openrouter'],
      )
      mocks.gatewayCatalog.mockResolvedValue([DEEPSEEK])

      const { result } = await read()

      expect(gatewayModels(result).map(model => model.id))
        .toEqual([DEEPSEEK.id])
    })

    it('reads the Cloudflare catalog with the credentials of the viewer',
      async () => {
        const credentials = { accountId: 'account', apiKey: 'key' }

        await startAs({}, ['cloudflare-gateway'])
        mocks.cloudflareCredentials.mockResolvedValue(credentials)
        mocks.cloudflareCatalog.mockResolvedValue([HAIKU])

        const { result } = await read()

        expect(mocks.cloudflareCredentials)
          .toHaveBeenCalledWith(personalKeyScope(ownerId))
        expect(mocks.cloudflareCatalog.mock.calls[0]![0]).toBe(credentials)
        expect(gatewayModels(result)[0]!.gatewayId).toBe('cloudflare')
      })

    it('names a gateway whose list cannot be read and keeps the others',
      async () => {
        await startAs({}, ['openrouter', 'vercel-gateway', 'openai'])
        mocks.gatewayCatalog.mockImplementation(async (gatewayId: string) => {
          if (gatewayId === 'vercel') {
            throw new Error('secret upstream text')
          }

          return [HAIKU]
        })

        const { result } = await read()

        expect(result.unavailableGateways).toEqual(['Vercel AI Gateway'])
        expect(gatewayModels(result)).toHaveLength(1)
        expect(JSON.stringify(result)).not.toContain('secret upstream')
      })

    it('offers no gateway for an artifact with Google data', async () => {
      const schema = await import('~~/server/db/schema')
      const { eq } = await import('drizzle-orm')

      await startAs({}, ['openrouter', 'openai'])
      mocks.gatewayCatalog.mockResolvedValue([HAIKU])
      await testDb.db.update(schema.artifacts)
        .set({ googleDerivedAt: new Date(1_700_000_000_000) })
        .where(eq(schema.artifacts.id, internalId))

      const { result } = await read()

      expect(result.gatewaysAllowed).toBe(false)
      expect(gatewayModels(result)).toEqual([])
      expect(mocks.gatewayCatalog).not.toHaveBeenCalled()
    })
  })

  describe('consent for AI requests (BES-740)', () => {
    it('says that the consent is given', async () => {
      await startAs({}, ['openai'])

      expect((await read()).result.consentGranted).toBe(true)
    })

    it('says that it is missing, and still lists the models', async () => {
      await startAs({ artifactConsents: null }, ['openai'])

      const { result } = await read()

      expect(result.consentGranted).toBe(false)
      expect(result.models.length).toBeGreaterThan(0)
    })
  })

  describe('default model', () => {
    it('is the cheapest model of the first provider with a key', async () => {
      await startAs({}, ['anthropic', 'openai'])

      const { result } = await read()

      expect(result.defaultModelId).toBe('gpt-6-luna')
    })

    it('moves to the next provider when OpenAI has no key', async () => {
      await startAs({}, ['anthropic', 'google'])

      const { result } = await read()

      expect(result.defaultModelId).toBe('claude-haiku-5-5')
    })

    it('skips a provider whose transfer is not consented', async () => {
      await startAs({}, ['deepseek', 'google'])

      const { result } = await read()

      expect(result.defaultModelId).toBe('gemini-3.5-flash-lite')
    })

    it('is a model that appears in the list', async () => {
      await startAs({}, ['xai'])

      const { result } = await read()
      const ids = result.models.map((model: BridgeModelRow) => {
        return model.id
      })

      expect(result.defaultModelId).toBe('grok-4.20-0309-non-reasoning')
      expect(ids).toContain(result.defaultModelId)
    })
  })

  describe('remaining calls', () => {
    it('starts at the full caps', async () => {
      await startAs({}, ['openai'])

      const { result } = await read()

      expect(result.remaining).toEqual({
        hour: ARTIFACT_BRIDGE_HOURLY_LIMIT.max,
        day: ARTIFACT_BRIDGE_DAILY_LIMIT.max,
      })
      expect(result.limits).toEqual({
        hour: ARTIFACT_BRIDGE_HOURLY_LIMIT.max,
        day: ARTIFACT_BRIDGE_DAILY_LIMIT.max,
      })
    })

    it('subtracts what the viewer already used', async () => {
      await startAs({}, ['openai'])

      const now = Date.now()

      kv.entries.set(
        `artifact-bridge:hour:${ownerId}:${internalId}`,
        JSON.stringify({ key: 'h', count: 7, lastRequest: now, windowStart: now }),
      )
      kv.entries.set(
        `artifact-bridge:day:${ownerId}`,
        JSON.stringify({ key: 'd', count: 40, lastRequest: now, windowStart: now }),
      )

      const { result } = await read()

      expect(result.remaining).toEqual({
        hour: ARTIFACT_BRIDGE_HOURLY_LIMIT.max - 7,
        day: ARTIFACT_BRIDGE_DAILY_LIMIT.max - 40,
      })
    })

    it('answers 0 when a cap is used up and never goes negative',
      async () => {
        await startAs({}, ['openai'])

        const now = Date.now()

        kv.entries.set(
          `artifact-bridge:hour:${ownerId}:${internalId}`,
          JSON.stringify({
            key: 'h',
            count: ARTIFACT_BRIDGE_HOURLY_LIMIT.max + 5,
            lastRequest: now,
            windowStart: now,
          }),
        )

        const { result } = await read()

        expect(result.remaining.hour).toBe(0)
        expect(result.remaining.day).toBe(ARTIFACT_BRIDGE_DAILY_LIMIT.max)
      })

    it('resets a cap whose window has passed', async () => {
      await startAs({}, ['openai'])

      const longAgo = Date.now()
        - ARTIFACT_BRIDGE_HOURLY_LIMIT.window * 1000
        - 1000

      kv.entries.set(
        `artifact-bridge:hour:${ownerId}:${internalId}`,
        JSON.stringify({
          key: 'h',
          count: ARTIFACT_BRIDGE_HOURLY_LIMIT.max,
          lastRequest: longAgo,
          windowStart: longAgo,
        }),
      )

      const { result } = await read()

      expect(result.remaining.hour).toBe(ARTIFACT_BRIDGE_HOURLY_LIMIT.max)
    })

    it('does not use up a call by reading', async () => {
      await startAs({}, ['openai'])

      await read()
      await read()

      const counters = kv.put.mock.calls.filter(([key]) => {
        return key.startsWith('artifact-bridge:')
      })

      expect(counters).toEqual([])
    })
  })
})
