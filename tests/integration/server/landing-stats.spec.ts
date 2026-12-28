import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const defineCachedFunction = vi.fn((handler: unknown) => handler)

describe('landing statistics', () => {
  let sqlite: InstanceType<typeof Database>

  beforeEach(() => {
    vi.resetModules()
    defineCachedFunction.mockClear()
    vi.stubGlobal('defineCachedFunction', defineCachedFunction)

    sqlite = new Database(':memory:')
    const now = Math.floor(Date.now() / 1000)
    const day = 24 * 60 * 60
    const recent = now - 2 * day
    const previous = now - 40 * day
    const old = now - 90 * day

    sqlite.exec(`
      CREATE TABLE users (id integer PRIMARY KEY, created_at integer);
      CREATE TABLE chats (id integer PRIMARY KEY, created_at integer);
      CREATE TABLE messages (id integer PRIMARY KEY, created_at integer);
      CREATE TABLE files (
        id integer PRIMARY KEY,
        source text NOT NULL,
        type text NOT NULL,
        created_at integer
      );
      CREATE TABLE chat_shares (id integer PRIMARY KEY, created_at integer);
      CREATE TABLE research_jobs (
        id integer PRIMARY KEY,
        status text NOT NULL,
        created_at integer
      );
      CREATE TABLE projects (id integer PRIMARY KEY, created_at integer);
      CREATE TABLE documents (
        id integer PRIMARY KEY,
        status text NOT NULL,
        created_at integer
      );
      CREATE TABLE artifacts (
        id integer PRIMARY KEY,
        takedown_at integer,
        created_at integer
      );
      INSERT INTO documents (id, status, created_at) VALUES
        (1, 'ready', ${recent}),
        (2, 'failed', ${recent});
      INSERT INTO artifacts (id, takedown_at, created_at) VALUES
        (1, NULL, ${recent}),
        (2, ${recent}, ${recent});
      CREATE TABLE connectors (
        id integer PRIMARY KEY,
        status text NOT NULL,
        enabled integer NOT NULL,
        created_at integer
      );
      CREATE TABLE skills (id integer PRIMARY KEY, created_at integer);
      CREATE TABLE organizations (id integer PRIMARY KEY, created_at integer);

      INSERT INTO users (id, created_at) VALUES
        (1, ${old}), (2, ${previous}), (3, ${recent}), (4, ${recent});
      INSERT INTO chats (id, created_at) VALUES (1, ${recent});
      INSERT INTO messages (id, created_at) VALUES
        (1, ${recent}), (2, ${recent}), (3, ${previous});
      INSERT INTO files (id, source, type, created_at) VALUES
        (1, 'upload', 'image/jpeg', ${recent}),
        (2, 'upload', 'application/pdf', ${previous}),
        (3, 'assistant', 'image/webp', ${recent}),
        (4, 'assistant', 'application/pdf', ${recent});
      INSERT INTO chat_shares (id, created_at) VALUES
        (1, ${old}), (2, ${old});
      INSERT INTO research_jobs (id, status, created_at) VALUES
        (1, 'completed', ${recent}),
        (2, 'completed', ${previous}),
        (3, 'running', ${recent});
      INSERT INTO projects (id, created_at) VALUES (1, ${previous});
      INSERT INTO connectors (id, status, enabled, created_at) VALUES
        (1, 'ready', 1, ${recent}),
        (2, 'needs-auth', 1, ${recent}),
        (3, 'ready', 0, ${recent});
      INSERT INTO skills (id, created_at) VALUES (1, ${recent});
      INSERT INTO organizations (id, created_at) VALUES
        (1, ${old}), (2, ${previous}), (3, ${recent});
    `)

    const database = drizzle({ client: sqlite })

    vi.stubGlobal('useDb', () => database)
  })

  afterEach(() => {
    sqlite.close()
    vi.unstubAllGlobals()
  })

  it('counts totals and 30-day windows for every metric', async () => {
    const { LANDING_STATS_CACHE_NAME, readStatsFromDb } = await import(
      '../../../server/utils/landing/stats'
    )

    const result = await readStatsFromDb()

    expect(result).toMatchObject({
      users: 4,
      chats: 1,
      messages: 3,
      files: 4,
      uploadedFiles: 2,
      generatedImages: 1,
      sharedChats: 2,
      researches: 2,
      projects: 1,
      documents: 1,
      artifacts: 1,
      connectors: 1,
      skills: 1,
      organizations: 3,
      updatedAt: expect.any(String),
    })
    expect(result.changes).toMatchObject({
      users: { recent: 2, previous: 1 },
      messages: { recent: 2, previous: 1 },
      uploadedFiles: { recent: 1, previous: 1 },
      generatedImages: { recent: 1, previous: 0 },
      sharedChats: { recent: 0, previous: 0 },
      researches: { recent: 1, previous: 1 },
      projects: { recent: 0, previous: 1 },
      connectors: { recent: 1, previous: 0 },
      organizations: { recent: 1, previous: 1 },
    })
    expect(result.changes.files).toBeUndefined()
    expect(LANDING_STATS_CACHE_NAME).toBe('landing-stats-v7')
    expect(defineCachedFunction).toHaveBeenCalledWith(
      expect.any(Function),
      expect.objectContaining({ name: LANDING_STATS_CACHE_NAME }),
    )
  })
})
