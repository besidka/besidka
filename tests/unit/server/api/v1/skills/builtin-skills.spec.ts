import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '~~/server/db/schema'
import { GOOGLE_SCOPES } from '#shared/utils/google-scopes'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../../../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../../../../setup/helpers/memory-extraction-db'
import {
  createFakeSkillBucket,
  createFakeSkillKv,
} from '../../../../../setup/helpers/skills-db'
import {
  createSkillsRouteEvent,
  stubSkillsRouteGlobals,
} from '../../../../../setup/helpers/skills-route'

const mocks = vi.hoisted(() => ({
  activeFlags: new Set<string>(),
  evaluate: vi.fn(),
  env: {} as Record<string, unknown>,
  logger: { set: vi.fn() },
}))

vi.mock('cloudflare:workers', () => ({ env: mocks.env }))

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { skillPublicIdMockFactory } = await import(
    '../../../../../setup/helpers/skills-public-id-mock'
  )

  return await skillPublicIdMockFactory()
})

vi.mock('nuxt/server', async () => {
  const { skillsNuxtServerMockFactory } = await import(
    '../../../../../setup/helpers/skills-route'
  )

  return await skillsNuxtServerMockFactory()
})

vi.mock('~~/server/utils/features/guards', () => ({
  requireFeature: async (_event: unknown, flag: string) => {
    if (!mocks.activeFlags.has(flag)) {
      throw Object.assign(new Error('Not found'), { status: 404 })
    }

    return { active: true }
  },
}))

vi.mock('~~/server/utils/features/context', () => ({
  evaluateFeatureForEvent: async (
    _event: unknown,
    flag: string,
    _spaceId: unknown,
    options?: unknown,
  ) => {
    mocks.evaluate(flag, options)

    return { active: mocks.activeFlags.has(flag) }
  },
}))

vi.mock('~~/server/utils/logging/request-logger', () => ({
  useRequestLogger: () => mocks.logger,
}))

async function importHandler(path: string) {
  const { default: handler } = await import(path)

  return handler as (input: unknown) => Promise<any>
}

async function failureOf(promise: Promise<unknown>) {
  try {
    await promise
  } catch (exception) {
    return exception as { status: number, message: string }
  }

  throw new Error('Expected a rejection')
}

describe('built-in skills routes', () => {
  let testDb: MemoryExtractionTestDb
  let userId: number

  async function connectDrive() {
    await testDb.db.insert(schema.googleConnections).values({
      userId,
      clientMode: 'besidka',
      grantedScopes: [GOOGLE_SCOPES.driveFile],
      status: 'active',
    } as typeof schema.googleConnections.$inferInsert)
  }

  async function list() {
    const handler = await importHandler('~~/server/api/v1/skills/index.get')

    return await handler(createSkillsRouteEvent({}))
  }

  async function view(name: string) {
    const handler = await importHandler(
      '~~/server/api/v1/builtin-skills/[name].get',
    )

    return await handler(createSkillsRouteEvent({ params: { name } }))
  }

  beforeEach(async () => {
    mocks.activeFlags = new Set(['skills', 'google.drive', 'code-execution'])
    mocks.logger.set.mockClear()
    mocks.evaluate.mockClear()
    testDb = createMemoryExtractionTestDb()
    userId = await seedUser(testDb.db, null)
    stubSkillsRouteGlobals({
      userId,
      db: testDb.db,
      kv: createFakeSkillKv(),
      bucket: createFakeSkillBucket(),
    })
  })

  afterEach(() => {
    testDb.close()
    vi.unstubAllGlobals()
  })

  describe('GET /api/v1/skills', () => {
    it('lists the built-ins apart from the user skills', async () => {
      await connectDrive()

      const result = await list()

      expect(result.skills).toEqual([])
      expect(result.counts.sources.all).toBe(0)
      expect(result.builtinSkills.map((skill: { name: string }) => {
        return skill.name
      })).toEqual(['google-docs', 'google-sheets', 'google-slides'])
      expect(result.builtinSkills[0]).not.toHaveProperty('files')
    })

    it('records no feature exposure for the flags it reads', async () => {
      await connectDrive()
      await list()

      const calls = mocks.evaluate.mock.calls.filter(([flag]) => {
        return flag === 'google.drive' || flag === 'code-execution'
      })

      expect(calls.length).toBe(2)

      for (const [, options] of calls) {
        expect(options).toEqual({ recordExposure: false })
      }
    })

    it('lists none without a Drive connection', async () => {
      expect((await list()).builtinSkills).toEqual([])
    })

    it('lists none without Run code access', async () => {
      await connectDrive()
      mocks.activeFlags.delete('code-execution')

      expect((await list()).builtinSkills).toEqual([])
    })

    it('lists none without the Google Drive flag', async () => {
      await connectDrive()
      mocks.activeFlags.delete('google.drive')

      expect((await list()).builtinSkills).toEqual([])
    })
  })

  describe('GET /api/v1/builtin-skills/[name]', () => {
    it('returns the SKILL.md text to a user with access', async () => {
      await connectDrive()

      const result = await view('google-slides')

      expect(result.skill.id).toBe('builtin:google-slides')
      expect(result.text).toContain('# Editing a Google Slides deck')
    })

    it('records no feature exposure for the flags it reads', async () => {
      await connectDrive()
      await view('google-docs')

      const calls = mocks.evaluate.mock.calls.filter(([flag]) => {
        return flag === 'google.drive' || flag === 'code-execution'
      })

      expect(calls.length).toBe(2)

      for (const [, options] of calls) {
        expect(options).toEqual({ recordExposure: false })
      }
    })

    it.each([
      ['without a Drive connection', async () => {}],
      ['without Run code access', async () => {
        await connectDrive()
        mocks.activeFlags.delete('code-execution')
      }],
    ])('answers 404 %s and never the text', async (_label, arrange) => {
      await arrange()

      const failure = await failureOf(view('google-slides'))

      expect(failure.status).toBe(404)
      expect(JSON.stringify(failure)).not.toContain('Editing a Google')
    })

    it('answers 404 for an unknown name', async () => {
      await connectDrive()

      expect((await failureOf(view('google-forms'))).status).toBe(404)
    })

    it('answers 404 with the skills flag off', async () => {
      await connectDrive()
      mocks.activeFlags.delete('skills')

      expect((await failureOf(view('google-docs'))).status).toBe(404)
    })
  })
})
