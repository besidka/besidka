import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createMemoryExtractionTestDb,
  seedChat,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import { createSkillsRouteEvent } from '../../setup/helpers/skills-route'
import type { SkillsRouteEvent } from '../../setup/helpers/skills-route'
import { createFakeConnectorKv } from '../../setup/helpers/connectors-oauth'
import * as schema from '~~/server/db/schema'
import {
  addRunCodeToUserMessage,
  loadRunCodeRequestMode,
} from '~~/server/utils/code-execution/run-code-request'

const ORIGIN = 'https://besidka.com'

const mocks = vi.hoisted(() => ({
  flags: new Set<string>(['tool-approvals', 'code-execution']),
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

const getPath = '~~/server/api/v1/code-execution/run-code-permission/index.get'
const putPath = '~~/server/api/v1/code-execution/run-code-permission/index.put'

describe('Run code request permission routes', () => {
  let testDb: MemoryExtractionTestDb
  let userId: number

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
    mocks.flags = new Set(['tool-approvals', 'code-execution'])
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

  it('reads "ask" when nothing is stored', async () => {
    expect(await call(getPath)).toEqual({ mode: 'ask' })
  })

  it('stores a mode and reads it back', async () => {
    expect(await call(putPath, { body: { mode: 'allow' } }))
      .toEqual({ mode: 'allow' })
    expect(await loadRunCodeRequestMode(userId, testDb.db)).toBe('allow')
    expect(await call(putPath, { body: { mode: 'blocked' } }))
      .toEqual({ mode: 'blocked' })
    expect(testDb.sqlite
      .prepare('select count(*) as total from besidka_tool_permissions')
      .get()).toEqual({ total: 1 })
  })

  it('answers 400 for an unknown mode or extra keys', async () => {
    for (const body of [{ mode: 'always' }, { mode: 'ask', tool: 'x' }, {}]) {
      expect((await failureOf(call(putPath, { body }))).status).toBe(400)
    }
  })

  it('needs both flags and a session', async () => {
    mocks.flags = new Set(['tool-approvals'])

    expect((await failureOf(call(getPath))).status).toBe(404)

    mocks.flags = new Set(['code-execution'])

    expect((await failureOf(call(getPath))).status).toBe(404)

    mocks.flags = new Set(['tool-approvals', 'code-execution'])
    vi.stubGlobal('useUserSession', async () => null)

    expect((await failureOf(call(getPath))).status).toBe(401)
  })

  it('refuses a cross-site write', async () => {
    const failure = await failureOf(call(putPath, {
      body: { mode: 'allow' },
      headers: { 'origin': 'https://evil.example', 'sec-fetch-site': 'cross-site' },
    }))

    expect(failure.status).toBe(403)
    expect(await loadRunCodeRequestMode(userId, testDb.db)).toBe('ask')
  })

  it('reads an unknown stored mode as Never', async () => {
    testDb.sqlite.prepare(
      'insert into besidka_tool_permissions '
      + '(user_id, tool_name, mode, created_at, updated_at) '
      + 'values (?, ?, ?, ?, ?)',
    ).run(userId, 'request_run_code', 'sometimes', Date.now(), Date.now())

    expect(await loadRunCodeRequestMode(userId, testDb.db)).toBe('blocked')
  })

  it('adds code_execution once to the user message a reply answers',
    async () => {
      const chat = await seedChat(testDb.db, userId)

      await testDb.db.insert(schema.messages).values({
        chatId: chat.id,
        role: 'user',
        parts: [{ type: 'text', text: 'Edit the sheet' }],
        tools: ['web_search'],
        publicId: 'USER-MESSAGE',
      } as typeof schema.messages.$inferInsert)

      await addRunCodeToUserMessage(testDb.db, {
        chatId: chat.id,
        messagePublicId: 'USER-MESSAGE',
      })
      await addRunCodeToUserMessage(testDb.db, {
        chatId: chat.id,
        messagePublicId: 'USER-MESSAGE',
      })

      const row = await testDb.db.query.messages.findFirst({
        where: { publicId: 'USER-MESSAGE' },
        columns: { tools: true },
      })

      expect(row?.tools).toEqual(['web_search', 'code_execution'])
    })
})
