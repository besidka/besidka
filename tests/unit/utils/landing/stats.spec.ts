import { beforeEach, describe, expect, it, vi } from 'vitest'

function createDb(row: Record<string, number> | null) {
  return {
    get: vi.fn(async () => row),
  }
}

async function importStats() {
  return import('../../../../server/utils/landing/stats')
}

describe('landing stats', () => {
  let capturedCacheOptions: Record<string, unknown> | undefined

  beforeEach(() => {
    vi.resetModules()
    capturedCacheOptions = undefined
    vi.stubGlobal('defineCachedFunction', vi.fn((
      fn: unknown,
      options: Record<string, unknown>,
    ) => {
      capturedCacheOptions = options

      return fn
    }))
  })

  it('maps every counted table into the stats shape, including researches', async () => {
    const db = createDb({
      users: 10,
      chats: 20,
      messages: 30,
      files: 40,
      uploadedFiles: 35,
      generatedImages: 5,
      sharedChats: 5,
      researches: 7,
    })

    vi.stubGlobal('useDb', () => db)

    const { readStatsFromDb } = await importStats()
    const result = await readStatsFromDb()

    expect(result).toMatchObject({
      users: 10,
      chats: 20,
      messages: 30,
      files: 40,
      uploadedFiles: 35,
      generatedImages: 5,
      sharedChats: 5,
      researches: 7,
      updatedAt: expect.any(String),
    })
    expect(db.get).toHaveBeenCalledTimes(1)
  })

  it('defaults every count to zero when the query returns no row', async () => {
    const db = createDb(null)

    vi.stubGlobal('useDb', () => db)

    const { readStatsFromDb } = await importStats()
    const result = await readStatsFromDb()

    expect(result).toMatchObject({
      users: 0,
      chats: 0,
      messages: 0,
      files: 0,
      uploadedFiles: 0,
      generatedImages: 0,
      sharedChats: 0,
      researches: 0,
      skills: 0,
      updatedAt: expect.any(String),
    })
    expect(result.changes.users).toEqual({ recent: 0, previous: 0 })
  })

  it('maps the 30-day window columns into changes', async () => {
    vi.stubGlobal('useDb', () => createDb({
      users: 10,
      users_recent: 4,
      users_previous: 2,
      skills: 3,
      skills_recent: 3,
      skills_previous: 0,
    }))

    const { readStatsFromDb } = await importStats()
    const result = await readStatsFromDb()

    expect(result.changes.users).toEqual({ recent: 4, previous: 2 })
    expect(result.changes.skills).toEqual({ recent: 3, previous: 0 })
    expect(result.changes.files).toBeUndefined()
  })

  it('builds windows of 30 days ending now', async () => {
    const { buildLandingStatsSql } = await importStats()
    const query = buildLandingStatsSql(100_000_000)

    expect(query).toContain('created_at >= 97408000')
    expect(query).toContain(
      'created_at >= 94816000 AND created_at < 97408000',
    )
    expect(query).toContain(
      `(SELECT count(*) FROM connectors WHERE status = 'ready' AND enabled = 1)`
      + ' AS connectors',
    )
    expect(query).toContain(
      `(SELECT count(*) FROM documents WHERE status = 'ready') AS documents`,
    )
    expect(query).toContain(
      '(SELECT count(*) FROM artifacts WHERE takedown_at IS NULL) AS artifacts',
    )
  })

  it('bumps the cache name to v6 so the new fields cannot be served stale', async () => {
    vi.stubGlobal('useDb', () => createDb(null))

    await importStats()

    expect(capturedCacheOptions).toMatchObject({
      name: 'landing-stats-v6',
      group: 'landing',
    })
  })
})
