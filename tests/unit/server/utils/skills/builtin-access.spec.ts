import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../../../setup/helpers/memory-extraction-db'
import {
  createFakeSkillBucket,
  seedSkillWithFiles,
} from '../../../../setup/helpers/skills-db'

const mocks = vi.hoisted(() => ({
  activeFlags: new Set<string>(),
  evaluateFeatureForEvent: vi.fn(),
}))

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { skillPublicIdMockFactory } = await import(
    '../../../../setup/helpers/skills-public-id-mock'
  )

  return await skillPublicIdMockFactory()
})

vi.mock('~~/server/utils/features/context', () => ({
  evaluateFeatureForEvent: mocks.evaluateFeatureForEvent,
}))

const schema = await import('~~/server/db/schema')
const { GOOGLE_SCOPES } = await import('#shared/utils/google-scopes')
const {
  findAvailableBuiltinSkill,
  listAvailableBuiltinSkills,
  listBuiltinSkillsForSend,
  resolveBuiltinSkillAccess,
} = await import('~~/server/utils/skills/builtin-access')
const { isDecodableSkillPublicId } = await import(
  '~~/server/utils/skills/ids'
)

const logger = { set: vi.fn() }
const event = { context: {} }
const FULL_ACCESS = {
  isGoogleDriveActive: true,
  isCodeExecutionAvailable: true,
}

describe('built-in skill access', () => {
  let testDb: MemoryExtractionTestDb
  let userId: number

  async function connectDrive(overrides: {
    status?: 'active' | 'revoked'
    scopes?: string[]
    clientMode?: 'besidka' | 'byo'
  } = {}) {
    await testDb.db.insert(schema.googleConnections).values({
      userId,
      clientMode: overrides.clientMode ?? 'besidka',
      grantedScopes: overrides.scopes ?? [GOOGLE_SCOPES.driveFile],
      status: overrides.status ?? 'active',
    } as typeof schema.googleConnections.$inferInsert)
  }

  function list(access = FULL_ACCESS) {
    return listAvailableBuiltinSkills({ db: testDb.db, userId, access })
  }

  beforeEach(async () => {
    testDb = createMemoryExtractionTestDb()
    userId = await seedUser(testDb.db)
    logger.set.mockClear()
    mocks.activeFlags = new Set(['google.drive', 'code-execution'])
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

  it('never decodes a built-in id, so no D1 path sees one', () => {
    expect(isDecodableSkillPublicId('builtin:google-sheets')).toBe(false)
    expect(isDecodableSkillPublicId('builtin:google-docs')).toBe(false)
    expect(isDecodableSkillPublicId('builtin:google-slides')).toBe(false)
  })

  it('lists all three with Drive connected and Run code access', async () => {
    await connectDrive()

    const skills = await list()

    expect(skills.map(skill => skill.name)).toEqual([
      'google-docs',
      'google-sheets',
      'google-slides',
    ])
    expect(skills.map(skill => skill.command)).toEqual([
      'google-docs',
      'google-sheets',
      'google-slides',
    ])
  })

  it.each([
    ['no Google Drive flag', { ...FULL_ACCESS, isGoogleDriveActive: false }],
    ['no Run code access', { ...FULL_ACCESS, isCodeExecutionAvailable: false }],
  ])('lists none with %s and reads nothing', async (_label, access) => {
    await connectDrive()

    const select = vi.spyOn(testDb.db, 'select')

    expect(await list(access)).toEqual([])
    expect(select).not.toHaveBeenCalled()
  })

  it('lists none without a connection', async () => {
    expect(await list()).toEqual([])
  })

  it('lists none for a revoked connection', async () => {
    await connectDrive({ status: 'revoked' })

    expect(await list()).toEqual([])
  })

  it('lists none without the drive.file scope', async () => {
    await connectDrive({ scopes: [GOOGLE_SCOPES.driveReadonly] })

    expect(await list()).toEqual([])
  })

  it('lists none when only the bring-your-own client is connected', async () => {
    await connectDrive({ clientMode: 'byo' })

    expect(await list()).toEqual([])
  })

  it('hides a built-in when the user has a skill with the same name', async () => {
    await connectDrive()
    await seedSkillWithFiles(testDb.db, createFakeSkillBucket(), {
      userId,
      files: {
        'SKILL.md': '---\nname: google-sheets\ndescription: Mine\n---\nMine\n',
      },
      skill: { name: 'google-sheets', enabled: false },
    })

    const skills = await list()

    expect(skills.map(skill => skill.name)).toEqual([
      'google-docs',
      'google-slides',
    ])
  })

  it('takes only the command away when a user skill holds it', async () => {
    await connectDrive()
    await seedSkillWithFiles(testDb.db, createFakeSkillBucket(), {
      userId,
      files: {
        'SKILL.md': '---\nname: my-docs\ndescription: Mine\n---\nMine\n',
      },
      skill: { name: 'my-docs', slashCommand: true, slashName: 'google-docs' },
    })

    const skills = await list()
    const docs = skills.find(skill => skill.name === 'google-docs')

    expect(skills).toHaveLength(3)
    expect(docs?.command).toBeNull()
  })

  it('reads the two flags for the request', async () => {
    mocks.activeFlags = new Set(['google.drive'])

    expect(await resolveBuiltinSkillAccess(event, null, logger)).toEqual({
      isGoogleDriveActive: true,
      isCodeExecutionAvailable: false,
    })
  })

  it('is off in an organization, where personal Google never works',
    async () => {
      expect(await resolveBuiltinSkillAccess(event, 7, logger)).toMatchObject({
        isGoogleDriveActive: false,
      })
    })

  it('records exposure by default and none when asked not to', async () => {
    await resolveBuiltinSkillAccess(event, null, logger)

    for (const call of mocks.evaluateFeatureForEvent.mock.calls) {
      expect(call[3]).toEqual({})
    }

    mocks.evaluateFeatureForEvent.mockClear()
    await resolveBuiltinSkillAccess(event, null, logger, {
      recordExposure: false,
    })

    expect(mocks.evaluateFeatureForEvent).toHaveBeenCalledTimes(2)

    for (const call of mocks.evaluateFeatureForEvent.mock.calls) {
      expect(call[3]).toEqual({ recordExposure: false })
    }
  })

  describe('listBuiltinSkillsForSend', () => {
    function forSend() {
      return listBuiltinSkillsForSend({
        event,
        db: testDb.db,
        userId,
        organizationId: null,
        logger,
      })
    }

    it('lists the built-ins once for a user with access', async () => {
      await connectDrive()
      mocks.activeFlags.add('skills')

      expect((await forSend()).map(skill => skill.name)).toEqual([
        'google-docs',
        'google-sheets',
        'google-slides',
      ])
    })

    it('lists none and reads nothing with the skills flag off', async () => {
      await connectDrive()

      const select = vi.spyOn(testDb.db, 'select')

      expect(await forSend()).toEqual([])
      expect(select).not.toHaveBeenCalled()
    })
  })

  describe('findAvailableBuiltinSkill', () => {
    function find(skillId: string) {
      return findAvailableBuiltinSkill({
        event,
        db: testDb.db,
        userId,
        organizationId: null,
        skillId,
        logger,
      })
    }

    it('finds a built-in the user may run', async () => {
      await connectDrive()

      expect((await find('builtin:google-slides'))?.name)
        .toBe('google-slides')
    })

    it('finds nothing without Run code access', async () => {
      await connectDrive()
      mocks.activeFlags = new Set(['google.drive'])

      expect(await find('builtin:google-slides')).toBeNull()
    })

    it('finds nothing without a Drive connection', async () => {
      expect(await find('builtin:google-slides')).toBeNull()
    })

    it('finds nothing for an unknown or stored id', async () => {
      await connectDrive()

      expect(await find('builtin:unknown')).toBeNull()
      expect(await find('abc123')).toBeNull()
    })
  })
})
