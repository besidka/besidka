import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import * as schema from '~~/server/db/schema'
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
  seedSkillWithFiles,
} from '../../../../../setup/helpers/skills-db'
import type {
  FakeSkillBucket,
  FakeSkillKv,
} from '../../../../../setup/helpers/skills-db'
import {
  skillMarkdown,
  validSkillArchive,
} from '../../../../../setup/helpers/skill-archives'

const mocks = vi.hoisted(() => {
  return {
    enabledFlags: new Set<string>(),
    invalidateStorageCache: vi.fn(async () => undefined),
    previewGithubImport: vi.fn(),
    logger: { set: vi.fn() },
  }
})

vi.mock('~~/server/api/v1/storage/index.get', () => ({
  invalidateStorageCache: mocks.invalidateStorageCache,
}))

vi.mock('~~/server/utils/skills/import/github-preview', () => ({
  previewGithubImport: mocks.previewGithubImport,
}))

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { skillPublicIdMockFactory } = await import(
    '../../../../../setup/helpers/skills-public-id-mock'
  )

  return await skillPublicIdMockFactory()
})

vi.mock('~~/server/utils/features/evaluate', async (importOriginal) => {
  const original = await importOriginal<
    typeof import('~~/server/utils/features/evaluate')
  >()

  return {
    ...original,
    getFeatureEvaluationConfig: () => ({}),
    loadFeatureRules: async () => ({}),
    loadUserFeatureState: async () => null,
    evaluateFeature: async (flag: string) => {
      return { value: mocks.enabledFlags.has(flag) }
    },
    isFeatureActive: (_flag: string, resolution: { value: boolean }) => {
      return resolution.value
    },
  }
})

const {
  createMcpSkill,
  importMcpSkill,
  updateMcpSkill,
} = await import('~~/server/utils/mcp/private/skills')

const SITE_URL = 'https://besidka.com'
const CLIENT_ID = 'client-abc'

function toBase64(bytes: Uint8Array): string {
  let binary = ''

  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }

  return btoa(binary)
}

async function failureOf(promise: Promise<unknown>) {
  try {
    await promise
  } catch (exception) {
    return exception as { status: number, message: string }
  }

  throw new Error('Expected a rejection')
}

describe('MCP skill import and commands', () => {
  let testDb: MemoryExtractionTestDb
  let bucket: FakeSkillBucket
  let kv: FakeSkillKv
  let userId: number

  function context() {
    return {
      db: testDb.db,
      kv: kv as never,
      bucket: bucket as never,
      userId,
      clientId: CLIENT_ID,
      logger: mocks.logger,
      siteUrl: SITE_URL,
    }
  }

  async function skillRow(skillId: string) {
    const [row] = await testDb.db.select()
      .from(schema.skills)
      .where(eq(schema.skills.id, skillId))

    return row!
  }

  async function seedOwned(
    skill: Partial<typeof schema.skills.$inferInsert> = {},
  ) {
    return await seedSkillWithFiles(testDb.db, bucket, {
      userId,
      files: { 'SKILL.md': skillMarkdown() },
      skill: { name: 'review-pr', enabled: true, ...skill },
    })
  }

  beforeEach(async () => {
    testDb = createMemoryExtractionTestDb()
    bucket = createFakeSkillBucket()
    kv = createFakeSkillKv()
    userId = await seedUser(testDb.db)
    mocks.enabledFlags = new Set(['skills'])
    mocks.previewGithubImport.mockReset()
    mocks.logger.set.mockClear()
  })

  afterEach(() => {
    testDb.close()
  })

  describe('import_skill from an archive', () => {
    it('saves the skill switched off for review with its command',
      async () => {
        const result = await importMcpSkill(context(), {
          archiveBase64: toBase64(validSkillArchive()),
          fileName: 'review-pr.skill',
          command: '/review',
        })

        expect(result.imported).toBe(true)

        if (!result.imported) {
          return
        }

        expect(result).toMatchObject({
          kind: 'created',
          name: 'review-pr',
          enabled: false,
          status: 'needs-review',
          command: 'review',
          source: 'zip',
        })
        expect(result.reviewUrl).toContain(`skill=${result.id}`)

        const row = await skillRow(result.id)

        expect(row.enabled).toBe(false)
        expect(row.status).toBe('needs-review')
        expect(row.slashName).toBe('review')
        expect(row.createdVia).toBe('mcp')
        expect(row.createdByClientId).toBe(CLIENT_ID)
        expect(row.modelInvocable).toBe(false)
        expect(row.filesCount).toBe(2)
      })

    it('does not ask for a license tick at import', async () => {
      const result = await importMcpSkill(context(), {
        archiveBase64: toBase64(validSkillArchive()),
      })

      expect(result.imported).toBe(true)

      if (!result.imported) {
        return
      }

      expect(result.licenseClass).toBe('none')
      expect(result.warnings.join(' ')).toContain('confirms the terms')
    })

    it('answers a taken name with the id to update', async () => {
      const { skillId } = await seedOwned()
      const failure = await failureOf(importMcpSkill(context(), {
        archiveBase64: toBase64(validSkillArchive()),
      }))

      expect(failure.status).toBe(409)
      expect(failure.message).toContain(`asUpdateOf: "${skillId}"`)
    })

    it('saves an update as a pending version and leaves the skill on',
      async () => {
        const { skillId } = await seedOwned()
        const result = await importMcpSkill(context(), {
          archiveBase64: toBase64(validSkillArchive()),
          asUpdateOf: skillId,
        })

        expect(result).toMatchObject({
          imported: true,
          kind: 'pending',
          id: skillId,
          enabled: true,
          status: 'ready',
        })
        expect(result).toHaveProperty(
          'reviewUrl',
          expect.stringMatching(/\?skill=\w+&review=1$/),
        )

        const row = await skillRow(skillId)

        expect(row.pendingVersion).toBe(2)
        expect(row.currentVersion).toBe(1)
        expect(row.enabled).toBe(true)
        expect(row.status).toBe('ready')
        expect(result).toMatchObject({ replacedPendingVersion: null })

        const again = await importMcpSkill(context(), {
          archiveBase64: toBase64(validSkillArchive({
            'extra.md': 'Another file\n',
          })),
          asUpdateOf: skillId,
        })

        expect(again).toMatchObject({
          pendingVersion: 3,
          replacedPendingVersion: 2,
          message: expect.stringContaining('This change replaced version 2'),
        })
      })

    it('refuses bad input before anything is stored', async () => {
      const both = await failureOf(importMcpSkill(context(), {
        url: 'https://github.com/a/b',
        archiveBase64: 'AAAA',
      }))
      const neither = await failureOf(importMcpSkill(context(), {}))
      const notBase64 = await failureOf(importMcpSkill(context(), {
        archiveBase64: 'not base64!',
      }))
      const badName = await failureOf(importMcpSkill(context(), {
        archiveBase64: 'AAAA',
        fileName: 'skill.tar',
      }))

      expect(both.status).toBe(400)
      expect(neither.status).toBe(400)
      expect(notBase64.status).toBe(400)
      expect(badName.status).toBe(400)
      expect(bucket.putCalls).toHaveLength(0)
    })

    it('refuses a command another skill uses before importing',
      async () => {
        await seedOwned({ slashName: 'review' })

        const storedBefore = bucket.putCalls.length
        const failure = await failureOf(importMcpSkill(context(), {
          archiveBase64: toBase64(validSkillArchive(
            {},
            skillMarkdown({ name: 'other-skill' }),
          )),
          command: 'review',
        }))

        expect(failure.status).toBe(409)
        expect(bucket.putCalls).toHaveLength(storedBefore)
      })
  })

  describe('import_skill from a link', () => {
    it('needs the link import flag', async () => {
      const failure = await failureOf(importMcpSkill(context(), {
        url: 'https://github.com/a/b',
      }))

      expect(failure.status).toBe(404)
      expect(mocks.previewGithubImport).not.toHaveBeenCalled()
    })

    it('passes a pick list back to the caller', async () => {
      mocks.enabledFlags.add('skills.import-url')
      mocks.previewGithubImport.mockResolvedValue({
        pick: {
          owner: 'a',
          repo: 'b',
          ref: 'main',
          sha: 'c'.repeat(40),
          total: 2,
          truncated: false,
          max: 50,
          candidates: [
            { path: 'skills/one', name: 'one' },
            { path: 'skills/two', name: 'two' },
          ],
        },
      })

      const result = await importMcpSkill(context(), {
        url: 'https://github.com/a/b',
      })

      expect(result.imported).toBe(false)
      expect([...kv.values.keys()].some((key) => {
        return key.startsWith('mcp:rate-limit:skill-writes')
      })).toBe(false)
      expect([...kv.values.keys()].some((key) => {
        return key.startsWith('skills-import-rate-limit')
      })).toBe(true)
      expect(mocks.previewGithubImport).toHaveBeenCalledWith(
        expect.objectContaining({
          body: { url: 'https://github.com/a/b', path: undefined },
        }),
      )
    })
  })

  describe('import limit', () => {
    it('shares the app\'s hourly import limit', async () => {
      kv.values.set(
        `skills-import-rate-limit:${userId}`,
        JSON.stringify({ count: 10, lastRequest: Date.now() }),
      )

      const failure = await failureOf(importMcpSkill(context(), {
        archiveBase64: toBase64(validSkillArchive()),
        fileName: 'review-pr.zip',
      }))

      expect(failure.status).toBe(429)
    })
  })

  describe('commands', () => {
    it('sets a command at create', async () => {
      const result = await createMcpSkill(context(), {
        files: [{ path: 'SKILL.md', content: skillMarkdown() }],
        command: 'review',
      })

      expect(result.command).toBe('review')
      expect((await skillRow(result.id)).slashName).toBe('review')
    })

    it('changes only the command and switches the skill off', async () => {
      const { skillId } = await seedOwned({ status: 'ready' })
      const result = await updateMcpSkill(context(), {
        id: skillId,
        command: '/rv',
      })

      expect(result).toMatchObject({
        unchanged: false,
        command: 'rv',
        previousCommand: null,
      })

      const row = await skillRow(skillId)

      expect(row.slashName).toBe('rv')
      expect(row.enabled).toBe(false)
      expect(row.status).toBe('needs-review')
    })

    it('removes a command without switching the skill off', async () => {
      const { skillId } = await seedOwned({
        status: 'ready',
        slashName: 'rv',
      })

      await updateMcpSkill(context(), { id: skillId, command: null })

      const row = await skillRow(skillId)

      expect(row.slashName).toBeNull()
      expect(row.enabled).toBe(true)
      expect(row.status).toBe('ready')
    })

    it('refuses a reserved command and an empty update', async () => {
      const { skillId } = await seedOwned()
      const reserved = await failureOf(updateMcpSkill(context(), {
        id: skillId,
        command: 'cost',
      }))
      const empty = await failureOf(updateMcpSkill(context(), {
        id: skillId,
      }))
      const noBase = await failureOf(updateMcpSkill(context(), {
        id: skillId,
        changes: [{ op: 'put', path: 'a.md', content: 'x' }],
      }))

      expect(reserved.status).toBe(400)
      expect(empty.status).toBe(400)
      expect(noBase.status).toBe(400)
      expect((await skillRow(skillId)).slashName).toBeNull()
    })
  })
})
