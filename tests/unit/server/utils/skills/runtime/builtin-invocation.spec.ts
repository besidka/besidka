import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../../../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../../../../setup/helpers/memory-extraction-db'
import { createFakeSkillBucket } from '../../../../../setup/helpers/skills-db'

const mocks = vi.hoisted(() => ({
  activeFlags: new Set<string>(),
  evaluateFeatureForEvent: vi.fn(),
}))

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { skillPublicIdMockFactory } = await import(
    '../../../../../setup/helpers/skills-public-id-mock'
  )

  return await skillPublicIdMockFactory()
})

vi.mock('~~/server/utils/features/context', () => ({
  evaluateFeatureForEvent: mocks.evaluateFeatureForEvent,
}))

const schema = await import('~~/server/db/schema')
const { GOOGLE_SCOPES } = await import('#shared/utils/google-scopes')
const { BUILTIN_SKILLS } = await import('#shared/utils/skills/builtin')
const {
  findSkillTitleSource,
  loadSkillInvocationContent,
  resolveSkillInvocationPart,
  SKILL_INVOCATION_ERROR_CODE,
} = await import('~~/server/utils/skills/runtime/invocation')

const logger = { set: vi.fn() }
const event = { context: {} }

function invocationPart(name = 'google-sheets', skillId = `builtin:${name}`) {
  return {
    type: 'data-skill-invocation',
    data: { skillId, name: 'forged-name', version: 9 },
  }
}

async function failureOf(promise: Promise<unknown>) {
  try {
    await promise
  } catch (exception) {
    return exception as { status: number, code?: string }
  }

  throw new Error('Expected a rejection')
}

describe('built-in skill invocation', () => {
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

  function resolve(
    parts: Array<{ type: string }>,
    onUnavailable: 'throw' | 'drop' = 'throw',
  ) {
    return resolveSkillInvocationPart({
      event,
      db: testDb.db,
      userId,
      organizationId: null,
      parts,
      logger,
      onUnavailable,
    })
  }

  beforeEach(async () => {
    testDb = createMemoryExtractionTestDb()
    userId = await seedUser(testDb.db)
    logger.set.mockClear()
    mocks.activeFlags = new Set(['skills', 'google.drive', 'code-execution'])
    mocks.evaluateFeatureForEvent.mockReset()
    mocks.evaluateFeatureForEvent.mockImplementation(
      async (_event: unknown, flag: string) => {
        return { active: mocks.activeFlags.has(flag) }
      },
    )
  })

  afterEach(() => {
    testDb.close()
  })

  it('rewrites the part from the registry for a user with access', async () => {
    await connectDrive()

    const parts = await resolve([
      { type: 'text', text: 'fix it' },
      invocationPart(),
    ] as Array<{ type: string }>)

    expect(parts[1]).toEqual({
      type: 'data-skill-invocation',
      data: { skillId: 'builtin:google-sheets', name: 'google-sheets', version: 2 },
    })
  })

  it.each([
    ['without a Drive connection', async () => {}],
    ['without Run code access', async () => {
      await connectDrive()
      mocks.activeFlags.delete('code-execution')
    }],
    ['without the Google Drive flag', async () => {
      await connectDrive()
      mocks.activeFlags.delete('google.drive')
    }],
    ['with the skills flag off', async () => {
      await connectDrive()
      mocks.activeFlags.delete('skills')
    }],
  ])('refuses the attached built-in %s', async (_label, arrange) => {
    await arrange()

    const failure = await failureOf(resolve([invocationPart()]))

    expect(failure.status).toBe(400)
    expect(failure.code).toBe(SKILL_INVOCATION_ERROR_CODE)
  })

  it('gives a chat title its own title and description', async () => {
    const parts = [invocationPart()]

    await connectDrive()

    const input = {
      event, db: testDb.db, userId, organizationId: null, parts, logger,
    }
    const sheets = BUILTIN_SKILLS.find((skill) => {
      return skill.id === 'builtin:google-sheets'
    })

    expect(await findSkillTitleSource(input)).toEqual({
      description: sheets?.description,
      builtinTitle: 'Google Sheets',
    })

    mocks.activeFlags.delete('google.drive')

    expect(await findSkillTitleSource(input)).toBeNull()
  })

  it('drops it from a stored message once access ended', async () => {
    const parts = await resolve([
      { type: 'text', text: 'fix it' },
      invocationPart(),
    ] as Array<{ type: string }>, 'drop')

    expect(parts).toEqual([{ type: 'text', text: 'fix it' }])
  })

  it('refuses an unknown built-in id', async () => {
    await connectDrive()

    const failure = await failureOf(resolve([
      invocationPart('google-forms'),
    ]))

    expect(failure.status).toBe(400)
  })

  it('loads the content from the repository without R2', async () => {
    const bucket = createFakeSkillBucket()
    const select = vi.spyOn(testDb.db, 'select')
    const loaded = await loadSkillInvocationContent({
      db: testDb.db,
      bucket,
      userId,
      invocation: {
        skillId: 'builtin:google-docs',
        name: 'google-docs',
        version: 1,
      },
      builtinSkills: BUILTIN_SKILLS,
    })

    expect(loaded?.row.sourceKind).toBe('builtin')
    expect(loaded?.loaded.body).toContain('# Editing a Google Doc')
    expect(select).not.toHaveBeenCalled()
    expect(bucket.get).not.toHaveBeenCalled()
  })

  it.each([
    ['no list', undefined],
    ['an empty list', []],
    ['a list without that skill', BUILTIN_SKILLS.slice(1)],
  ])('does not load a built-in that is not in the user\'s list: %s',
    async (_label, builtinSkills) => {
      const loaded = await loadSkillInvocationContent({
        db: testDb.db,
        bucket: createFakeSkillBucket(),
        userId,
        invocation: {
          skillId: BUILTIN_SKILLS[0]!.id,
          name: BUILTIN_SKILLS[0]!.name,
          version: 1,
        },
        builtinSkills,
      })

      expect(loaded).toBeNull()
    })

  it('checks a given list instead of reading the connection again',
    async () => {
      const select = vi.spyOn(testDb.db, 'select')
      const parts = await resolveSkillInvocationPart({
        event,
        db: testDb.db,
        userId,
        parts: [invocationPart()] as Array<{ type: string }>,
        builtinSkills: BUILTIN_SKILLS,
        logger,
      })

      expect(parts[0]).toMatchObject({
        data: { skillId: 'builtin:google-sheets' },
      })
      expect(select).not.toHaveBeenCalled()
      expect(mocks.evaluateFeatureForEvent).toHaveBeenCalledTimes(1)
    })

  it('refuses an attached built-in missing from a given list', async () => {
    const failure = await failureOf(resolveSkillInvocationPart({
      event,
      db: testDb.db,
      userId,
      parts: [invocationPart()] as Array<{ type: string }>,
      builtinSkills: [],
      logger,
    }))

    expect(failure.status).toBe(400)
  })
})
