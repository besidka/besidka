import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../../../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../../../../setup/helpers/memory-extraction-db'
import {
  createFakeSkillBucket,
  seedSkillWithFiles,
} from '../../../../../setup/helpers/skills-db'
import type { FakeSkillBucket } from '../../../../../setup/helpers/skills-db'

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { skillPublicIdMockFactory } = await import(
    '../../../../../setup/helpers/skills-public-id-mock'
  )

  return await skillPublicIdMockFactory()
})

const schema = await import('~~/server/db/schema')
const { GOOGLE_SCOPES } = await import('#shared/utils/google-scopes')
const { SKILL_CATALOG_BUDGET_TOKENS } = await import(
  '#shared/utils/skills-policy'
)
const { estimateMemoryTokens } = await import('#shared/utils/memory-tokens')
const { listAvailableBuiltinSkills } = await import(
  '~~/server/utils/skills/builtin-access'
)
const { BUILTIN_SKILL_RUN_CODE_OFF_NOTE } = await import(
  '~~/server/utils/skills/runtime/builtin'
)
const { prepareSkillsForSend } = await import(
  '~~/server/utils/skills/runtime/send'
)
const {
  SKILL_CATALOG_BUILTIN_INSTRUCTION,
  SKILL_CATALOG_BUILTIN_MARKER,
  buildSkillCatalog,
} = await import('~~/server/utils/skills/runtime/catalog')

const logger = { set: vi.fn() }
const FULL_ACCESS = {
  isGoogleDriveActive: true,
  isCodeExecutionAvailable: true,
}

interface ExecutableTool {
  execute: (input: unknown, options: unknown) => Promise<unknown>
  inputSchema: { safeParse: (value: unknown) => { success: boolean } }
}

function activationPart(skillId: string, name: string) {
  return {
    type: 'data-skill-activation',
    data: { skillId, name, version: 1, activatedAt: '2026-11-30T00:00:00Z' },
  }
}

describe('built-in skills in a send', () => {
  let testDb: MemoryExtractionTestDb
  let bucket: FakeSkillBucket
  let userId: number

  async function connectDrive() {
    await testDb.db.insert(schema.googleConnections).values({
      userId,
      clientMode: 'besidka',
      grantedScopes: [GOOGLE_SCOPES.driveFile],
      status: 'active',
    } as typeof schema.googleConnections.$inferInsert)
  }

  async function seed(name: string, skill: Record<string, unknown> = {}) {
    return (await seedSkillWithFiles(testDb.db, bucket, {
      userId,
      files: {
        'SKILL.md': `---\nname: ${name}\ndescription: About ${name}\n---\n`
          + `${name.toUpperCase()} BODY\n`,
      },
      skill: {
        name,
        description: `About ${name}`,
        enabled: true,
        modelInvocable: true,
        ...skill,
      },
    })).skillId
  }

  async function prepare(
    overrides: Partial<Parameters<typeof prepareSkillsForSend>[0]> & {
      builtinAccess?: typeof FULL_ACCESS
    } = {},
  ) {
    const { builtinAccess, ...sendOverrides } = overrides
    const access = 'builtinAccess' in overrides ? builtinAccess : FULL_ACCESS
    const builtinSkills = access
      ? await listAvailableBuiltinSkills({ db: testDb.db, userId, access })
      : []

    return prepareSkillsForSend({
      db: testDb.db,
      getBucket: () => bucket,
      userId,
      isSkillsActive: true,
      isToolCallingAllowed: true,
      family: 'anthropic',
      storedMessages: [],
      newMessageParts: [{ type: 'text', text: 'fix my sheet' }],
      userMessageText: 'fix my sheet',
      isStoredUserMessage: false,
      builtinSkills,
      isCodeExecutionActive: true,
      logger,
      ...sendOverrides,
    })
  }

  beforeEach(async () => {
    testDb = createMemoryExtractionTestDb()
    bucket = createFakeSkillBucket()
    userId = await seedUser(testDb.db)
    logger.set.mockClear()
  })

  afterEach(() => {
    testDb.close()
  })

  describe('catalog gating', () => {
    it('lists the three with Drive, Run code access and Run code on', async () => {
      await connectDrive()

      const result = await prepare()

      expect(result.toolsRegistered).toBe(true)
      expect(result.instructionBlock).toContain(
        `- google-sheets ${SKILL_CATALOG_BUILTIN_MARKER}: Use when`,
      )
      expect(result.instructionBlock).toContain('- google-docs ')
      expect(result.instructionBlock).toContain('- google-slides ')
      expect(result.instructionBlock).toContain(
        SKILL_CATALOG_BUILTIN_INSTRUCTION,
      )
      expect(result.holdsSkillText).toBe(false)
    })

    it('lists none when Run code is off for this send', async () => {
      await connectDrive()

      const result = await prepare({ isCodeExecutionActive: false })

      expect(result.toolsRegistered).toBe(false)
      expect(result.instructionBlock).toBeNull()
    })

    it('lists none without Google Drive connected', async () => {
      const result = await prepare()

      expect(result.toolsRegistered).toBe(false)
      expect(result.instructionBlock).toBeNull()
    })

    it.each([
      ['no Google Drive flag', { ...FULL_ACCESS, isGoogleDriveActive: false }],
      ['no Run code access', {
        ...FULL_ACCESS,
        isCodeExecutionAvailable: false,
      }],
    ])('lists none with %s', async (_label, builtinAccess) => {
      await connectDrive()

      const result = await prepare({ builtinAccess })

      expect(result.instructionBlock).toBeNull()
    })

    it('lists none when the caller passes no access', async () => {
      await connectDrive()

      const result = await prepare({ builtinAccess: undefined })

      expect(result.instructionBlock).toBeNull()
    })

    it('lets the user skill with the same name win', async () => {
      await connectDrive()
      await seed('google-sheets')

      const result = await prepare()

      expect(result.instructionBlock).toContain(
        '- google-sheets: About google-sheets',
      )
      expect(result.instructionBlock).not.toContain(
        `- google-sheets ${SKILL_CATALOG_BUILTIN_MARKER}`,
      )
      expect(result.instructionBlock).toContain(
        `- google-docs ${SKILL_CATALOG_BUILTIN_MARKER}`,
      )
    })

    it('leaves a catalog without built-ins unchanged', async () => {
      await seed('writing-style')

      const result = await prepare()

      expect(result.instructionBlock).not.toContain(
        SKILL_CATALOG_BUILTIN_INSTRUCTION,
      )
    })

    it('never offers a built-in to the provider container', async () => {
      await connectDrive()

      const result = await prepare()

      expect(result.scriptCandidateSkillIds).toEqual([])
    })
  })

  describe('tools', () => {
    it('activates a built-in from the repository without D1 or R2', async () => {
      await connectDrive()

      const result = await prepare()
      const activate = result.tools.activate_skill as unknown as ExecutableTool
      const select = vi.spyOn(testDb.db, 'select')
      const output = await activate.execute({ name: 'google-sheets' }, {}) as {
        status: string
        skillId: string
        content: string
        notice?: string
      }

      expect(output.status).toBe('activated')
      expect(output.skillId).toBe('builtin:google-sheets')
      expect(output.content).toContain('source="builtin"')
      expect(output.content).toContain('# Editing a Google Sheet')
      expect(output.notice).toBeUndefined()
      expect(select).not.toHaveBeenCalled()
      expect(bucket.get).not.toHaveBeenCalled()
      expect(result.getToolActivations()).toEqual([
        expect.objectContaining({ skillId: 'builtin:google-sheets' }),
      ])
    })

    it('reads SKILL.md of a built-in without D1 or R2', async () => {
      await connectDrive()

      const result = await prepare()
      const readFile = result.tools.read_skill_file as unknown as ExecutableTool
      const select = vi.spyOn(testDb.db, 'select')
      const output = await readFile.execute({
        skill: 'google-docs',
        path: 'SKILL.md',
      }, {}) as { content: string, skillId: string }

      expect(output.skillId).toBe('builtin:google-docs')
      expect(output.content).toContain('name: google-docs')
      expect(select).not.toHaveBeenCalled()
      expect(bucket.get).not.toHaveBeenCalled()
    })

    it('does not offer a built-in name to the tools without access', async () => {
      await seed('writing-style')

      const result = await prepare()
      const activate = result.tools.activate_skill as unknown as ExecutableTool
      const readFile = result.tools.read_skill_file as unknown as ExecutableTool

      expect(activate.inputSchema.safeParse({ name: 'google-sheets' }).success)
        .toBe(false)
      expect(readFile.inputSchema.safeParse({
        skill: 'google-sheets',
        path: 'SKILL.md',
      }).success).toBe(false)
    })
  })

  describe('attached built-in', () => {
    function attached(skillId: string, name: string) {
      return [
        { type: 'text', text: 'make totals bold' },
        { type: 'data-skill-invocation', data: { skillId, name, version: 1 } },
      ]
    }

    it('runs the attached command from the repository', async () => {
      await connectDrive()

      const result = await prepare({
        isCodeExecutionActive: false,
        newMessageParts: attached('builtin:google-sheets', 'google-sheets'),
        userMessageText: 'make totals bold',
      })

      expect(result.invocationBlock).toContain('# Editing a Google Sheet')
      expect(result.invocationBlock).toContain('ARGUMENTS: make totals bold')
      expect(result.streamActivations).toEqual([
        expect.objectContaining({
          data: expect.objectContaining({ skillId: 'builtin:google-sheets' }),
        }),
      ])
      expect(bucket.get).not.toHaveBeenCalled()
    })

    it('refuses an attached built-in the user may not run', async () => {
      await expect(prepare({
        newMessageParts: attached('builtin:google-sheets', 'google-sheets'),
      })).rejects.toMatchObject({ status: 400 })
    })

    it('runs a stored message without a built-in the user lost', async () => {
      const result = await prepare({
        isStoredUserMessage: true,
        newMessageParts: attached('builtin:google-sheets', 'google-sheets'),
      })

      expect(result.invocationBlock).toBeNull()
    })

    it('notes that Run code is off in an attached built-in\'s text', async () => {
      await connectDrive()

      const result = await prepare({
        isCodeExecutionActive: false,
        newMessageParts: attached('builtin:google-sheets', 'google-sheets'),
      })

      expect(result.invocationBlock).toContain(BUILTIN_SKILL_RUN_CODE_OFF_NOTE)
    })

    it('adds the attached built-in to the tool enum', async () => {
      await connectDrive()
      await seed('writing-style')

      const result = await prepare({
        isCodeExecutionActive: false,
        newMessageParts: attached('builtin:google-docs', 'google-docs'),
      })
      const readFile = result.tools.read_skill_file as unknown as ExecutableTool

      expect(readFile.inputSchema.safeParse({
        skill: 'google-docs',
        path: 'SKILL.md',
      }).success).toBe(true)
    })
  })

  describe('reinject', () => {
    const storedMessages = [
      { role: 'user', parts: [{ type: 'text', text: 'fix it' }] },
      {
        role: 'assistant',
        parts: [activationPart('builtin:google-slides', 'google-slides')],
      },
    ]

    it('keeps an earlier built-in activation active', async () => {
      await connectDrive()

      const result = await prepare({ storedMessages })

      expect(result.activeSkillsBlock).toContain('# Editing a Google Slides')
      expect(result.holdsSkillText).toBe(true)
      expect(bucket.get).not.toHaveBeenCalled()
    })

    it('ends a re-injected built-in with a Run code is off note when Run '
      + 'code is off in this message', async () => {
      await connectDrive()

      const off = await prepare({
        storedMessages,
        isCodeExecutionActive: false,
      })
      const on = await prepare({ storedMessages })

      expect(off.activeSkillsBlock).toContain(BUILTIN_SKILL_RUN_CODE_OFF_NOTE)
      expect(on.activeSkillsBlock).not.toContain(
        BUILTIN_SKILL_RUN_CODE_OFF_NOTE,
      )
    })

    it('drops it without a notice once Drive is gone', async () => {
      const result = await prepare({ storedMessages })

      expect(result.activeSkillsBlock).toBeNull()
      expect(result.instructionBlock).toBeNull()
    })

    it('drops it without a notice without Run code access', async () => {
      await connectDrive()

      const result = await prepare({
        storedMessages,
        builtinAccess: { ...FULL_ACCESS, isCodeExecutionAvailable: false },
      })

      expect(result.activeSkillsBlock).toBeNull()
    })
  })

  describe('catalog budget', () => {
    const builtins = [
      {
        name: 'google-docs',
        description: 'Use when the user attached a Google Doc or .docx file '
          + 'and asks to edit it. More text here.',
        builtin: true,
      },
      {
        name: 'google-sheets',
        description: 'Use when the user attached a Google Sheet or .xlsx '
          + 'file and asks to change it. More text here.',
        builtin: true,
      },
      {
        name: 'google-slides',
        description: 'Use when the user attached a Google Slides deck or '
          + '.pptx file and asks to change it. More text here.',
        builtin: true,
      },
    ]

    function userSkills(count: number, descriptionWords: number) {
      return Array.from({ length: count }, (_value, index) => {
        return {
          name: `user-skill-${String(index).padStart(3, '0')}`,
          description: `First sentence of skill ${index}. `
            + 'word '.repeat(descriptionWords),
        }
      })
    }

    it('stays within the budget with the three built-ins added', async () => {
      await connectDrive()

      for (let index = 0; index < 12; index += 1) {
        await seed(`user-skill-${index}`)
      }

      const result = await prepare()

      expect(estimateMemoryTokens(result.instructionBlock!, 'anthropic'))
        .toBeLessThanOrEqual(SKILL_CATALOG_BUDGET_TOKENS)
      expect(result.instructionBlock).toContain('- google-sheets ')
    })

    it('cuts built-ins to their first sentence like user skills', () => {
      const catalog = buildSkillCatalog({
        skills: [...userSkills(25, 80), ...builtins],
        family: 'anthropic',
      })!

      expect(catalog.detail).toBe('first-sentence')
      expect(catalog.tokens).toBeLessThanOrEqual(SKILL_CATALOG_BUDGET_TOKENS)
      expect(catalog.block).toContain(
        `- google-docs ${SKILL_CATALOG_BUILTIN_MARKER}: Use when the user `
        + 'attached a Google Doc or .docx file and asks to edit it.\n',
      )
      expect(catalog.block).not.toContain('More text here')
    })

    it('cuts built-ins to names only like user skills', () => {
      const catalog = buildSkillCatalog({
        skills: [...userSkills(150, 80), ...builtins],
        family: 'anthropic',
      })!

      expect(catalog.detail).toBe('names')
      expect(catalog.tokens).toBeLessThanOrEqual(SKILL_CATALOG_BUDGET_TOKENS)
      expect(catalog.block).toContain(
        `- google-sheets ${SKILL_CATALOG_BUILTIN_MARKER}\n`,
      )
      expect(catalog.omitted).toBe(0)
    })

    it('drops built-ins before any user skill when names overflow', () => {
      const users = userSkills(400, 0)
      const catalog = buildSkillCatalog({
        skills: [...builtins, ...users],
        family: 'anthropic',
      })!

      expect(catalog.detail).toBe('names')
      expect(catalog.omitted).toBeGreaterThan(0)
      expect(catalog.tokens).toBeLessThanOrEqual(SKILL_CATALOG_BUDGET_TOKENS)
      expect(catalog.block).not.toContain('google-sheets')

      const keptUsers = users.filter((skill) => {
        return catalog.block.includes(`- ${skill.name}\n`)
      })

      expect(keptUsers.length).toBe(users.length - catalog.omitted + 3)
      expect(catalog.block).toContain('- user-skill-000\n')
    })
  })
})
