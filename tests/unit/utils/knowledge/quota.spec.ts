import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getUserStorageUsageBytes } from '~~/server/utils/files/file-governance'
import { getUserKnowledgeTextBytes } from '~~/server/utils/knowledge/quota'

type SqliteDatabase = InstanceType<typeof Database>

/**
 * The better-sqlite3 driver has no select `.get()`, which the D1 driver
 * used in production provides, so the shim runs the real built SQL through
 * better-sqlite3 and exposes the same single-row `.get()`.
 */

function createDb(sqlite: SqliteDatabase) {
  sqlite.exec(`
    CREATE TABLE organizations (
      id integer PRIMARY KEY,
      suspended_at integer
    );
    CREATE TABLE organization_members (
      id integer PRIMARY KEY,
      organization_id integer NOT NULL,
      user_id integer NOT NULL,
      role text NOT NULL DEFAULT 'member'
    );
    CREATE TABLE projects (
      id integer PRIMARY KEY,
      user_id integer NOT NULL,
      organization_id integer,
      files_given_at integer
    );
    CREATE TABLE files (
      id integer PRIMARY KEY,
      created_at integer NOT NULL,
      updated_at integer NOT NULL,
      user_id integer NOT NULL,
      organization_id integer,
      storage_key text NOT NULL,
      name text NOT NULL,
      size integer NOT NULL,
      type text NOT NULL DEFAULT 'text/plain',
      source text NOT NULL DEFAULT 'upload',
      external_source text,
      held_by_project_id integer
    );

    CREATE TABLE artifacts (
      id integer PRIMARY KEY,
      created_at integer NOT NULL,
      updated_at integer NOT NULL,
      user_id integer NOT NULL,
      organization_id integer,
      current_version integer NOT NULL,
      total_bytes integer NOT NULL
    );

    CREATE TABLE project_knowledge_items (
      id integer PRIMARY KEY,
      created_at integer NOT NULL,
      updated_at integer NOT NULL,
      user_id integer NOT NULL,
      project_id integer NOT NULL,
      text_bytes integer NOT NULL
    );

    CREATE TABLE skills (
      id integer PRIMARY KEY AUTOINCREMENT,
      user_id integer NOT NULL
    );

    CREATE TABLE skill_files (
      id integer PRIMARY KEY AUTOINCREMENT,
      skill_id integer NOT NULL,
      user_id integer NOT NULL,
      version integer NOT NULL DEFAULT 1,
      path text NOT NULL DEFAULT 'SKILL.md',
      blob_sha256 text NOT NULL DEFAULT '',
      bytes integer NOT NULL DEFAULT 0,
      kind text NOT NULL DEFAULT 'other'
    );
  `)

  const builder = drizzle({ client: sqlite })

  return {
    all: vi.fn(async (query: Parameters<typeof builder.all>[0]) => {
      return builder.all(query)
    }),
    select(fields: Parameters<typeof builder.select>[0]) {
      return {
        from(table: Parameters<ReturnType<typeof builder.select>['from']>[0]) {
          return {
            where(condition: Parameters<
              ReturnType<ReturnType<typeof builder.select>['from']>['where']
            >[0]) {
              const query = builder
                .select(fields as never)
                .from(table)
                .where(condition)

              return {
                async get() {
                  const { sql, params } = query.toSQL()
                  const row = sqlite
                    .prepare(sql)
                    .raw()
                    .get(...params) as unknown[] | undefined

                  return row ? { used: row[0] } : undefined
                },
              }
            },
          }
        },
      }
    },
  }
}

describe('knowledge quota', () => {
  let sqlite: SqliteDatabase
  let nextId: number

  function insertFile(userId: number, size: number): void {
    nextId++
    sqlite
      .prepare(`
        INSERT INTO files
          (id, created_at, updated_at, user_id, storage_key, name, size)
        VALUES (?, 0, 0, ?, ?, 'f', ?)
      `)
      .run(nextId, userId, `key-${nextId}`, size)
  }

  function insertArtifact(
    userId: number,
    totalBytes: number,
    currentVersion = 1,
  ): void {
    nextId++
    sqlite
      .prepare(`
        INSERT INTO artifacts
          (id, created_at, updated_at, user_id, current_version, total_bytes)
        VALUES (?, 0, 0, ?, ?, ?)
      `)
      .run(nextId, userId, currentVersion, totalBytes)
  }

  function insertKnowledgeItem(
    userId: number,
    textBytes: number,
    organizationId: number | null = null,
  ): void {
    nextId++
    sqlite
      .prepare(`
        INSERT INTO projects (id, user_id, organization_id) VALUES (?, ?, ?)
      `)
      .run(nextId, userId, organizationId)
    sqlite
      .prepare(`
        INSERT INTO project_knowledge_items
          (id, created_at, updated_at, user_id, project_id, text_bytes)
        VALUES (?, 0, 0, ?, ?, ?)
      `)
      .run(nextId, userId, nextId, textBytes)
  }

  beforeEach(() => {
    nextId = 0
    sqlite = new Database(':memory:')

    const db = createDb(sqlite)

    vi.stubGlobal('useDb', () => db)
  })

  afterEach(() => {
    sqlite.close()
  })

  describe('getUserKnowledgeTextBytes', () => {
    it('returns zero when the user has no items', async () => {
      expect(await getUserKnowledgeTextBytes(1)).toBe(0)
    })

    it('sums the extracted text bytes of the user items', async () => {
      insertKnowledgeItem(1, 100)
      insertKnowledgeItem(1, 250)

      expect(await getUserKnowledgeTextBytes(1)).toBe(350)
    })

    it('ignores the items of other users', async () => {
      insertKnowledgeItem(1, 100)
      insertKnowledgeItem(2, 9_999)

      expect(await getUserKnowledgeTextBytes(1)).toBe(100)
    })

    it('counts items of an organization only for its member', async () => {
      insertKnowledgeItem(1, 100)
      insertKnowledgeItem(1, 40, 5)

      expect(await getUserKnowledgeTextBytes(1)).toBe(100)
      expect(await getUserStorageUsageBytes(1)).toBe(100)

      sqlite.exec(`
        INSERT INTO organizations (id) VALUES (5);
        INSERT INTO organization_members (organization_id, user_id)
        VALUES (5, 1)
      `)

      expect(await getUserKnowledgeTextBytes(1)).toBe(140)
      expect(await getUserStorageUsageBytes(1)).toBe(140)
    })

    it('ignores uploaded files', async () => {
      insertFile(1, 5_000)
      insertKnowledgeItem(1, 10)

      expect(await getUserKnowledgeTextBytes(1)).toBe(10)
    })
  })

  describe('getUserStorageUsageBytes', () => {
    it('returns zero for a user with neither files nor items', async () => {
      expect(await getUserStorageUsageBytes(1)).toBe(0)
    })

    it('returns the files sum alone when there is no knowledge', async () => {
      insertFile(1, 1_000)
      insertFile(1, 500)

      expect(await getUserStorageUsageBytes(1)).toBe(1_500)
    })

    it('returns the knowledge sum alone when there are no files', async () => {
      insertKnowledgeItem(1, 700)

      expect(await getUserStorageUsageBytes(1)).toBe(700)
    })

    it('adds the files sum and the knowledge sum', async () => {
      insertFile(1, 1_000)
      insertFile(1, 500)
      insertKnowledgeItem(1, 700)
      insertKnowledgeItem(1, 300)

      expect(await getUserStorageUsageBytes(1)).toBe(2_500)
    })

    it('does not count rows of other users', async () => {
      insertFile(1, 1_000)
      insertFile(2, 50_000)
      insertKnowledgeItem(1, 200)
      insertKnowledgeItem(2, 70_000)

      expect(await getUserStorageUsageBytes(1)).toBe(1_200)
      expect(await getUserStorageUsageBytes(2)).toBe(120_000)
    })

    it('adds artifact bytes to the same total', async () => {
      insertFile(1, 1_000)
      insertArtifact(1, 4_000)
      insertArtifact(1, 0, 0)
      insertArtifact(2, 90_000)
      insertKnowledgeItem(1, 500)

      expect(await getUserStorageUsageBytes(1)).toBe(5_500)
    })

    it('runs as a single statement', async () => {
      const all = vi.fn(async () => [{ used: 42 }])

      expect(await getUserStorageUsageBytes(1, { all } as never)).toBe(42)
      expect(all).toHaveBeenCalledTimes(1)
    })
  })
})
