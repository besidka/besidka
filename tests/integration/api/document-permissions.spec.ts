import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import { createSkillsRouteEvent } from '../../setup/helpers/skills-route'
import type { SkillsRouteEvent } from '../../setup/helpers/skills-route'
import { createFakeConnectorKv } from '../../setup/helpers/connectors-oauth'
import { loadDocumentPermissions } from '~~/server/utils/documents/tool-permissions'

const ORIGIN = 'https://besidka.com'

const mocks = vi.hoisted(() => ({
  flags: new Set<string>(['tool-approvals']),
}))

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { skillPublicIdMockFactory } = await import(
    '../../setup/helpers/skills-public-id-mock'
  )

  return await skillPublicIdMockFactory()
})

vi.mock('nuxt/server', async () => {
  const { connectorsNuxtServerMockFactory } = await import(
    '../../setup/helpers/connectors-oauth'
  )

  return await connectorsNuxtServerMockFactory()
})

vi.mock('~~/server/utils/features/guards', () => ({
  requireFeature: async (_event: unknown, flag: string) => {
    if (!mocks.flags.has(flag)) {
      throw Object.assign(new Error('Not found'), { status: 404 })
    }

    return { active: true }
  },
}))

vi.mock('~~/server/utils/logging/request-logger', () => ({
  useRequestLogger: () => ({ set: vi.fn() }),
}))

vi.mock('~~/server/utils/request-public-origin', () => ({
  resolveRequestPublicOrigin: () => 'https://besidka.com',
}))

type Handler = (event: SkillsRouteEvent) => Promise<any>

async function handler(path: string): Promise<Handler> {
  return (await import(path)).default as Handler
}

async function failureOf(promise: Promise<unknown>) {
  try {
    await promise
  } catch (exception) {
    return exception as { status: number }
  }

  throw new Error('Expected a rejection')
}

const getPath = '~~/server/api/v1/document-permissions/index.get'
const putPath = '~~/server/api/v1/document-permissions/index.put'

describe('Document and artifact permission routes', () => {
  let testDb: MemoryExtractionTestDb
  let userId: number

  function insertRow(toolName: string, mode: string) {
    testDb.sqlite.prepare(
      'insert into besidka_tool_permissions '
      + '(user_id, tool_name, mode, created_at, updated_at) '
      + 'values (?, ?, ?, ?, ?)',
    ).run(userId, toolName, mode, Date.now(), Date.now())
  }

  function call(path: string, partial: Partial<SkillsRouteEvent> = {}) {
    return handler(path).then((run) => {
      return run(createSkillsRouteEvent({
        ...partial,
        headers: {
          'origin': ORIGIN,
          'sec-fetch-site': 'same-origin',
          ...partial.headers,
        },
      }))
    })
  }

  beforeEach(async () => {
    mocks.flags = new Set(['tool-approvals'])
    testDb = createMemoryExtractionTestDb()
    userId = await seedUser(testDb.db, null)

    const kv = createFakeConnectorKv()

    vi.stubGlobal('useDb', () => testDb.db)
    vi.stubGlobal('useKV', () => kv)
    vi.stubGlobal('useUserSession', async () => {
      return { user: { id: String(userId) } }
    })
    vi.stubGlobal('useUnauthorizedError', () => {
      throw Object.assign(new Error('Unauthorized'), { status: 401 })
    })
  })

  afterEach(() => {
    testDb.close()
    vi.unstubAllGlobals()
  })

  it('reads the default for every setting when nothing is stored', async () => {
    expect(await call(getPath)).toEqual({
      tools: [
        {
          name: 'native__read_documents',
          title: 'Read documents',
          mode: 'allow',
          isDefault: true,
        },
        {
          name: 'native__write_documents',
          title: 'Create and edit documents',
          mode: 'allow',
          isDefault: true,
        },
        {
          name: 'native__write_artifacts',
          title: 'Create and edit artifacts',
          mode: 'allow',
          isDefault: true,
        },
      ],
    })
  })

  it('stores a mode as the user\'s own choice and leaves the others',
    async () => {
      const answer = await call(putPath, {
        body: { tool: 'native__write_documents', mode: 'ask' },
      })

      expect(answer.tools.map((tool: { mode: string, isDefault: boolean }) => {
        return [tool.mode, tool.isDefault]
      })).toEqual([['allow', true], ['ask', false], ['allow', true]])

      await call(putPath, {
        body: { tool: 'native__write_documents', mode: 'allow' },
      })

      expect((await loadDocumentPermissions(userId, testDb.db))
        .native__write_documents).toEqual({ mode: 'allow', isDefault: false })
      expect(testDb.sqlite
        .prepare('select count(*) as total from besidka_tool_permissions')
        .get()).toEqual({ total: 1 })
    })

  it('never reads the row of a Besidka tool with a similar name', async () => {
    insertRow('create_document', 'blocked')
    insertRow('create_artifact', 'blocked')

    const { tools } = await call(getPath)

    expect(tools.every((tool: { isDefault: boolean }) => tool.isDefault))
      .toBe(true)
  })

  it('answers 400 for an unknown tool, mode or extra keys', async () => {
    for (const body of [
      { tool: 'create_document', mode: 'ask' },
      { tool: 'native__write_documents', mode: 'always' },
      { tool: 'native__write_documents', mode: 'ask', other: true },
      { mode: 'ask' },
      {},
    ]) {
      expect((await failureOf(call(putPath, { body }))).status).toBe(400)
    }
  })

  it('needs the tool approvals flag and a session', async () => {
    mocks.flags = new Set()

    expect((await failureOf(call(getPath))).status).toBe(404)

    mocks.flags = new Set(['tool-approvals'])
    vi.stubGlobal('useUserSession', async () => null)

    expect((await failureOf(call(getPath))).status).toBe(401)
  })

  it('refuses a cross-site write', async () => {
    const failure = await failureOf(call(putPath, {
      body: { tool: 'native__write_artifacts', mode: 'allow' },
      headers: {
        'origin': 'https://evil.example',
        'sec-fetch-site': 'cross-site',
      },
    }))

    expect(failure.status).toBe(403)
    expect((await loadDocumentPermissions(userId, testDb.db))
      .native__write_artifacts.isDefault).toBe(true)
  })

  it('reads an unknown stored mode as Blocked', async () => {
    insertRow('native__read_documents', 'sometimes')

    expect((await loadDocumentPermissions(userId, testDb.db))
      .native__read_documents).toEqual({ mode: 'blocked', isDefault: false })
  })
})
