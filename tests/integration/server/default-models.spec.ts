import type { FeatureAdminContext } from '~~/server/utils/features/admin'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '~~/server/db/schema'
import { setDefaultModel } from '~~/server/utils/admin/default-models'
import { listAdminAuditLog } from '~~/server/utils/features/admin-queries'
import { loadDefaultModels } from '~~/server/utils/site/default-models'
import {
  selectDefaultModels,
  SITE_SNAPSHOT_CACHE_KEY,
} from '~~/server/utils/site/snapshot'
import { createMemoryExtractionTestDb } from '../../setup/helpers/memory-extraction-db'

const CHAT_MODEL = 'claude-haiku-5-5'

describe('default models of the site', () => {
  let testDb: MemoryExtractionTestDb
  let store: Map<string, string>
  let kv: {
    get: ReturnType<typeof vi.fn>
    put: ReturnType<typeof vi.fn>
    delete: ReturnType<typeof vi.fn>
  }
  let useDb: ReturnType<typeof vi.fn>
  const logger = { set: vi.fn() }

  function buildContext(): FeatureAdminContext {
    return {
      db: testDb.db,
      kv,
      actor: { userId: 1, kind: 'ui' },
      rolloutEnabled: true,
      logger,
    }
  }

  beforeEach(() => {
    testDb = createMemoryExtractionTestDb()
    store = new Map()
    kv = {
      get: vi.fn(async (key: string) => store.get(key) ?? null),
      put: vi.fn(async (key: string, value: string) => {
        store.set(key, value)
      }),
      delete: vi.fn(),
    }
    useDb = vi.fn(() => testDb.db)
    logger.set.mockClear()
    vi.stubGlobal('useKV', () => kv)
    vi.stubGlobal('useDb', useDb)
  })

  afterEach(() => {
    testDb.close()
    vi.unstubAllGlobals()
  })

  it('shows a change to the next reader and records it', async () => {
    expect(await loadDefaultModels()).toEqual({})

    expect(await setDefaultModel(buildContext(), 'chat', CHAT_MODEL))
      .toEqual({ isChanged: true })
    expect(await loadDefaultModels()).toEqual({ chat: CHAT_MODEL })

    await setDefaultModel(buildContext(), 'chat', 'deepseek-flash')
    await setDefaultModel(buildContext(), 'chat', null)

    expect(await loadDefaultModels()).toEqual({})
    expect(await testDb.db.select().from(schema.siteSettings)).toEqual([])

    const { entries } = await listAdminAuditLog(testDb.db, {
      action: 'default-model.set',
    })

    expect(entries.map(({ before, after }) => ({ before, after }))).toEqual([
      {
        before: { task: 'chat', modelId: 'deepseek-flash' },
        after: { task: 'chat', modelId: null },
      },
      {
        before: { task: 'chat', modelId: CHAT_MODEL },
        after: { task: 'chat', modelId: 'deepseek-flash' },
      },
      {
        before: { task: 'chat', modelId: null },
        after: { task: 'chat', modelId: CHAT_MODEL },
      },
    ])
  })

  it('keeps the tasks apart', async () => {
    await setDefaultModel(buildContext(), 'chat', CHAT_MODEL)
    await setDefaultModel(buildContext(), 'background', 'deepseek-flash')
    await setDefaultModel(buildContext(), 'chat', null)

    expect(await loadDefaultModels()).toEqual({ background: 'deepseek-flash' })
  })

  it('writes nothing for the same model', async () => {
    await setDefaultModel(buildContext(), 'chat', CHAT_MODEL)

    expect(await setDefaultModel(buildContext(), 'chat', CHAT_MODEL))
      .toEqual({ isChanged: false })
    expect(await testDb.db.select().from(schema.featureAuditLog))
      .toHaveLength(1)
  })

  it('refuses a model that does not fit the task', async () => {
    await expect(setDefaultModel(buildContext(), 'dictation', CHAT_MODEL))
      .rejects.toMatchObject({ status: 400 })
    await expect(setDefaultModel(buildContext(), 'chat', 'no-such-model'))
      .rejects.toMatchObject({ status: 400 })
    expect(await selectDefaultModels(testDb.db)).toEqual({})
  })

  it('asks D1 only when KV has no snapshot', async () => {
    await loadDefaultModels()
    await loadDefaultModels()
    await loadDefaultModels()

    expect(useDb).toHaveBeenCalledTimes(1)
    expect(kv.put).toHaveBeenCalledWith(
      SITE_SNAPSHOT_CACHE_KEY,
      JSON.stringify({ defaultModels: {}, offers: [] }),
      { expirationTtl: 300 },
    )
  })

  it('goes back to the defaults in the code without KV or D1', async () => {
    await setDefaultModel(buildContext(), 'chat', CHAT_MODEL)
    kv.get.mockRejectedValue(new Error('KV is down'))

    expect(await loadDefaultModels(logger)).toEqual({ chat: CHAT_MODEL })

    useDb.mockImplementation(() => {
      throw new Error('D1 is down')
    })

    expect(await loadDefaultModels(logger)).toEqual({})
    expect(logger.set).toHaveBeenCalledWith({
      attributes: {
        siteSnapshot: { operation: 'load', error: 'D1 is down' },
      },
    })
  })

  it('keeps the change when KV refuses the snapshot', async () => {
    kv.put.mockRejectedValue(new Error('KV is down'))

    expect(await setDefaultModel(buildContext(), 'chat', CHAT_MODEL))
      .toEqual({ isChanged: true })
    expect(await selectDefaultModels(testDb.db)).toEqual({ chat: CHAT_MODEL })
  })
})
