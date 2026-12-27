import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '~~/server/db/schema'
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
import type { FakeSkillBucket } from '../../../../setup/helpers/skills-db'

const mocks = vi.hoisted(() => ({
  logger: { set: vi.fn() },
}))

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { skillPublicIdMockFactory } = await import(
    '../../../../setup/helpers/skills-public-id-mock'
  )

  return await skillPublicIdMockFactory()
})

const {
  deleteProviderSkill,
  ensureProviderSkill,
  releaseProviderCopiesForNewKey,
  listLiveProviderCopies,
  removeAllProviderCopies,
  removeProviderCopy,
} = await import('~~/server/utils/skills/provider-upload')
const { loadOwnedSkill } = await import('~~/server/utils/skills/versions/read')

const SKILL_MD = '---\nname: claude-api\ndescription: Calls the API\n---\n# Body\n'
const API_KEY = 'sk-ant-test'

type FetchInput = string | URL | Request

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function emptyResponse(status = 204) {
  return new Response(null, { status })
}

describe('provider upload', () => {
  let testDb: MemoryExtractionTestDb
  let bucket: FakeSkillBucket
  let userId: number

  async function seedScriptSkill(
    overrides: Partial<typeof schema.skills.$inferInsert> = {},
    files: Record<string, string> = {
      'SKILL.md': SKILL_MD,
      'scripts/run.py': 'print("hi")\n',
    },
  ) {
    const { skillId } = await seedSkillWithFiles(testDb.db, bucket, {
      userId,
      files,
      skill: {
        name: 'claude-api',
        allowScripts: true,
        enabled: true,
        ...overrides,
      },
    })
    const skill = await loadOwnedSkill(testDb.db, userId, skillId)

    return skill
  }

  beforeEach(async () => {
    vi.clearAllMocks()
    testDb = createMemoryExtractionTestDb()
    bucket = createFakeSkillBucket()
    userId = await seedUser(testDb.db, null)
    vi.stubGlobal('useDb', () => testDb.db)
    vi.stubGlobal('useFileStorage', () => bucket)
  })

  afterEach(() => {
    testDb.close()
    vi.unstubAllGlobals()
  })

  describe('releaseProviderCopiesForNewKey', () => {
    const NEW_KEY = 'sk-ant-new'

    async function seedCopy(savedKey: string = API_KEY) {
      await testDb.db.insert(schema.keys).values({
        userId,
        provider: 'anthropic',
        apiKey: savedKey,
      })

      return await seedScriptSkill({
        providerSkillId: 'skill_01',
        providerSkillVersion: '1:1759178010',
        providerUploadedName: 'bsk-c-api',
      })
    }

    function createFetcher(input: {
      newKeySees: boolean
      deleteStatus: number
    }) {
      return vi.fn(async (_url: FetchInput, init?: RequestInit) => {
        const headers = init?.headers as Record<string, string>

        if (headers['x-api-key'] === NEW_KEY) {
          return input.newKeySees
            ? jsonResponse({ id: 'skill_01' })
            : jsonResponse({ error: { type: 'not_found_error' } }, 404)
        }

        return jsonResponse({}, input.deleteStatus)
      })
    }

    async function release(fetcher: ReturnType<typeof createFetcher>) {
      return await releaseProviderCopiesForNewKey({
        db: testDb.db,
        userId,
        newApiKey: NEW_KEY,
        logger: mocks.logger,
        fetcher: fetcher as unknown as typeof fetch,
      })
    }

    function deleteKeys(fetcher: ReturnType<typeof createFetcher>) {
      return fetcher.mock.calls.filter(([, init]) => {
        return init?.method === 'DELETE'
      }).map(([, init]) => {
        return (init?.headers as Record<string, string>)['x-api-key']
      })
    }

    beforeEach(() => {
      vi.stubGlobal('useDecryptText', async (text: string) => text)
    })

    it('keeps a copy that the new key sees', async () => {
      const skill = await seedCopy()
      const fetcher = createFetcher({ newKeySees: true, deleteStatus: 200 })

      expect(await release(fetcher)).toEqual([])
      expect(deleteKeys(fetcher)).toEqual([])
      expect((await loadOwnedSkill(testDb.db, userId, skill.id)))
        .toMatchObject({ providerSkillId: 'skill_01' })
    })

    it('deletes another workspace copy with the old key', async () => {
      const skill = await seedCopy()
      const fetcher = createFetcher({ newKeySees: false, deleteStatus: 200 })

      expect(await release(fetcher)).toEqual([])
      expect(deleteKeys(fetcher)).toEqual([API_KEY])
      expect((await loadOwnedSkill(testDb.db, userId, skill.id)))
        .toMatchObject({ providerSkillId: null })
    })

    it('names the copies that the old key could not delete', async () => {
      const skill = await seedCopy()
      const fetcher = createFetcher({ newKeySees: false, deleteStatus: 401 })

      expect(await release(fetcher))
        .toEqual([{ skillId: skill.id, name: 'claude-api' }])
    })

    it('asks nothing when the same key is saved again', async () => {
      await seedCopy(NEW_KEY)

      const fetcher = createFetcher({ newKeySees: false, deleteStatus: 200 })

      expect(await release(fetcher)).toEqual([])
      expect(fetcher).not.toHaveBeenCalled()
    })

    it('asks nothing without a live copy', async () => {
      const fetcher = createFetcher({ newKeySees: false, deleteStatus: 200 })

      expect(await release(fetcher)).toEqual([])
      expect(fetcher).not.toHaveBeenCalled()
    })
  })

  describe('ensureProviderSkill', () => {
    it('uploads with the renamed root folder and pins both versions', async () => {
      const skill = await seedScriptSkill()
      const uploader = vi.fn(async () => {
        return { providerSkillId: 'skill_01', latestVersion: '1759178010' }
      })

      const reference = await ensureProviderSkill({
        db: testDb.db,
        bucket,
        userId,
        skill,
        apiKey: API_KEY,
        logger: mocks.logger,
        uploader,
      })

      expect(uploader).toHaveBeenCalledTimes(1)

      const call = uploader.mock.calls[0]![0] as {
        files: Array<{ path: string, data: Uint8Array }>
        displayTitle: string
        apiKey: string
      }
      const paths = call.files.map(file => file.path).sort()

      expect(paths).toEqual([
        'bsk-c-api/SKILL.md',
        'bsk-c-api/scripts/run.py',
      ])
      expect(call.displayTitle).toMatch(/^Besidka [0-9a-f]{8}: claude-api$/)
      expect(call.apiKey).toBe(API_KEY)

      const skillMd = new TextDecoder().decode(
        call.files.find(file => file.path.endsWith('SKILL.md'))!.data,
      )

      expect(skillMd).toContain('name: bsk-c-api')
      expect(skillMd).toContain('Changed by Besidka')
      expect(reference).toEqual({
        skillId: skill.id,
        name: 'bsk-c-api',
        providerSkillId: 'skill_01',
        providerVersion: '1759178010',
      })

      const stored = await loadOwnedSkill(testDb.db, userId, skill.id)

      expect(stored).toMatchObject({
        providerSkillId: 'skill_01',
        providerSkillVersion: '1:1759178010',
        providerUploadedName: 'bsk-c-api',
        providerDeletedAt: null,
      })
    })

    it('keeps a name without a reserved word and its files as they are', async () => {
      const skill = await seedScriptSkill(
        { name: 'data-report' },
        {
          'SKILL.md': '---\nname: data-report\ndescription: d\n---\nBody\n',
          'scripts/run.py': 'x = 1\n',
        },
      )
      const uploader = vi.fn(async () => {
        return { providerSkillId: 'skill_02', latestVersion: '5' }
      })

      await ensureProviderSkill({
        db: testDb.db,
        bucket,
        userId,
        skill,
        apiKey: API_KEY,
        logger: mocks.logger,
        uploader,
      })

      const call = uploader.mock.calls[0]![0] as {
        files: Array<{ path: string, data: Uint8Array }>
      }

      expect(call.files.map(file => file.path).sort()).toEqual([
        'data-report/SKILL.md',
        'data-report/scripts/run.py',
      ])
      expect(new TextDecoder().decode(call.files[0]!.data)).not.toContain(
        'Changed by Besidka',
      )
    })

    async function ensureCurrentCopy(input: {
      fetcher: (url: FetchInput, init?: RequestInit) => Promise<Response>
    }) {
      const skill = await seedScriptSkill({
        providerSkillId: 'skill_01',
        providerSkillVersion: '1:1759178010',
        providerUploadedName: 'bsk-c-api',
      })
      const uploader = vi.fn(async () => {
        return { providerSkillId: 'skill_02', latestVersion: '1760000000' }
      })
      const fetcher = vi.fn(input.fetcher)
      const reference = await ensureProviderSkill({
        db: testDb.db,
        bucket,
        userId,
        skill,
        apiKey: API_KEY,
        logger: mocks.logger,
        uploader,
        fetcher: fetcher as unknown as typeof fetch,
      })

      return { skill, reference, uploader, fetcher }
    }

    it('reuses the current copy while the key still sees it', async () => {
      const { reference, uploader, fetcher } = await ensureCurrentCopy({
        fetcher: async () => jsonResponse({ id: 'skill_01' }),
      })

      expect(uploader).not.toHaveBeenCalled()
      expect(fetcher).toHaveBeenCalledTimes(1)
      expect(String(fetcher.mock.calls[0]![0]))
        .toBe('https://api.anthropic.com/v1/skills/skill_01')
      expect(fetcher.mock.calls[0]![1]?.method).toBe('GET')
      expect(reference).toMatchObject({
        providerSkillId: 'skill_01',
        providerVersion: '1759178010',
      })
    })

    it('uploads again when the key does not know the copy', async () => {
      const { skill, reference, uploader, fetcher } = await ensureCurrentCopy({
        fetcher: async () => jsonResponse(
          { type: 'error', error: { type: 'not_found_error' } },
          404,
        ),
      })
      const stored = await loadOwnedSkill(testDb.db, userId, skill.id)

      expect(uploader).toHaveBeenCalledTimes(1)
      expect(fetcher).toHaveBeenCalledTimes(1)
      expect(reference.providerSkillId).toBe('skill_02')
      expect(stored).toMatchObject({
        providerSkillId: 'skill_02',
        providerSkillVersion: '1:1760000000',
        providerDeletedAt: null,
      })
    })

    it.each([
      ['a server error', async () => jsonResponse({}, 500)],
      ['a 404 that is not about the skill', async () => jsonResponse({}, 404)],
      ['a network failure', async () => {
        throw new TypeError('network')
      }],
    ])('keeps the current copy on %s', async (_label, fetcher) => {
      const { reference, uploader } = await ensureCurrentCopy({ fetcher })

      expect(uploader).not.toHaveBeenCalled()
      expect(reference.providerSkillId).toBe('skill_01')
    })

    it('replaces the copy lazily when the version differs', async () => {
      const skill = await seedScriptSkill({
        providerSkillId: 'skill_old',
        providerSkillVersion: '0:1759178010',
        providerUploadedName: 'bsk-c-api',
      })
      let listed = 0
      const fetcher = vi.fn(async (
        _url: string | URL | Request,
        init?: RequestInit,
      ) => {
        if (init?.method === 'GET') {
          listed += 1

          return jsonResponse({
            data: listed === 1 ? [{ version: '1759178010' }] : [],
          })
        }

        return emptyResponse()
      })
      const uploader = vi.fn(async () => {
        return { providerSkillId: 'skill_new', latestVersion: '1760000000' }
      })

      const reference = await ensureProviderSkill({
        db: testDb.db,
        bucket,
        userId,
        skill,
        apiKey: API_KEY,
        logger: mocks.logger,
        uploader,
        fetcher: fetcher as unknown as typeof fetch,
      })

      const deleteUrls = fetcher.mock.calls
        .filter(([, init]) => init?.method === 'DELETE')
        .map(([url]) => String(url))

      expect(deleteUrls).toEqual([
        'https://api.anthropic.com/v1/skills/skill_old',
      ])
      expect(uploader).toHaveBeenCalledTimes(1)
      expect(reference.providerSkillId).toBe('skill_new')

      const stored = await loadOwnedSkill(testDb.db, userId, skill.id)

      expect(stored.providerSkillVersion).toBe('1:1760000000')
    })

    it('fails closed when the provider returns no version', async () => {
      const skill = await seedScriptSkill()
      const uploader = vi.fn(async () => {
        return { providerSkillId: 'skill_03', latestVersion: null }
      })
      const fetcher = vi.fn(async (_url: FetchInput, init?: RequestInit) => {
        return init?.method === 'GET'
          ? jsonResponse({ data: [] })
          : emptyResponse()
      })

      await expect(ensureProviderSkill({
        db: testDb.db,
        bucket,
        userId,
        skill,
        apiKey: API_KEY,
        logger: mocks.logger,
        uploader,
        fetcher: fetcher as unknown as typeof fetch,
      })).rejects.toMatchObject({ status: 502 })

      const stored = await loadOwnedSkill(testDb.db, userId, skill.id)

      expect(stored.providerSkillId).toBeNull()
      expect(fetcher.mock.calls.some(([url, init]) => {
        return init?.method === 'DELETE'
          && String(url).endsWith('/skills/skill_03')
      })).toBe(true)
    })

    it('keeps the copy of a concurrent request and deletes its own upload', async () => {
      const skill = await seedScriptSkill()
      const fetcher = vi.fn(async (
        _url: FetchInput,
        init?: RequestInit,
      ) => {
        return init?.method === 'GET'
          ? jsonResponse({ data: [] })
          : emptyResponse()
      })
      const uploader = vi.fn(async () => {
        await testDb.db.update(schema.skills)
          .set({
            providerSkillId: 'skill_winner',
            providerSkillVersion: '1:1760000000',
            providerUploadedName: 'bsk-c-api',
          })
          .where(eq(schema.skills.id, skill.id))

        return { providerSkillId: 'skill_ours', latestVersion: '1759178010' }
      })

      const reference = await ensureProviderSkill({
        db: testDb.db,
        bucket,
        userId,
        skill,
        apiKey: API_KEY,
        logger: mocks.logger,
        uploader,
        fetcher: fetcher as unknown as typeof fetch,
      })
      const stored = await loadOwnedSkill(testDb.db, userId, skill.id)

      expect(reference).toMatchObject({
        providerSkillId: 'skill_winner',
        providerVersion: '1760000000',
      })
      expect(stored.providerSkillId).toBe('skill_winner')
      expect(fetcher.mock.calls.some(([url, init]) => {
        return init?.method === 'DELETE'
          && String(url).endsWith('/skills/skill_ours')
      })).toBe(true)
    })

    it('fails and deletes its own upload when the winner is not current', async () => {
      const skill = await seedScriptSkill()
      const fetcher = vi.fn(async (
        _url: FetchInput,
        init?: RequestInit,
      ) => {
        return init?.method === 'GET'
          ? jsonResponse({ data: [] })
          : emptyResponse()
      })
      const uploader = vi.fn(async () => {
        await testDb.db.update(schema.skills)
          .set({
            providerSkillId: 'skill_stale',
            providerSkillVersion: '0:1',
          })
          .where(eq(schema.skills.id, skill.id))

        return { providerSkillId: 'skill_ours', latestVersion: '1759178010' }
      })

      await expect(ensureProviderSkill({
        db: testDb.db,
        bucket,
        userId,
        skill,
        apiKey: API_KEY,
        logger: mocks.logger,
        uploader,
        fetcher: fetcher as unknown as typeof fetch,
      })).rejects.toMatchObject({ status: 409 })
      expect(fetcher.mock.calls.some(([url, init]) => {
        return init?.method === 'DELETE'
          && String(url).endsWith('/skills/skill_ours')
      })).toBe(true)
    })

    it('does not store an id when the upload fails', async () => {
      const skill = await seedScriptSkill()
      const uploader = vi.fn(async () => {
        throw new Error('network down')
      })

      await expect(ensureProviderSkill({
        db: testDb.db,
        bucket,
        userId,
        skill,
        apiKey: API_KEY,
        logger: mocks.logger,
        uploader,
      })).rejects.toMatchObject({ status: 502 })

      const stored = await loadOwnedSkill(testDb.db, userId, skill.id)

      expect(stored.providerSkillId).toBeNull()
    })

    it('refuses a SKILL.md it cannot rename', async () => {
      const skill = await seedScriptSkill({}, {
        'SKILL.md': '# No frontmatter\n',
        'scripts/run.py': 'x = 1\n',
      })
      const uploader = vi.fn()

      await expect(ensureProviderSkill({
        db: testDb.db,
        bucket,
        userId,
        skill,
        apiKey: API_KEY,
        logger: mocks.logger,
        uploader,
      })).rejects.toMatchObject({ status: 400 })
      expect(uploader).not.toHaveBeenCalled()
    })
  })

  describe('deleteProviderSkill', () => {
    it('deletes the skill with every version in one call, without the beta header', async () => {
      const fetcher = vi.fn(async () => emptyResponse(200))

      const outcome = await deleteProviderSkill({
        providerSkillId: 'skill_01',
        apiKey: API_KEY,
        logger: mocks.logger,
        fetcher: fetcher as unknown as typeof fetch,
      })

      expect(outcome).toBe('deleted')
      expect(fetcher).toHaveBeenCalledTimes(1)

      const [url, init] = fetcher.mock.calls[0] as unknown as [
        string,
        RequestInit,
      ]

      expect(url).toBe('https://api.anthropic.com/v1/skills/skill_01')
      expect(init.method).toBe('DELETE')
      expect(init.redirect).toBe('manual')
      expect(init.headers).toMatchObject({ 'x-api-key': API_KEY })
      expect(init.headers).not.toHaveProperty('anthropic-beta')
    })

    it('calls the fetcher unbound, as the Workers fetch requires', async () => {
      const fetcher = vi.fn(function (this: unknown) {
        if (this !== undefined && this !== globalThis) {
          throw new TypeError('Illegal invocation')
        }

        return Promise.resolve(emptyResponse(200))
      })

      expect(await deleteProviderSkill({
        providerSkillId: 'skill_01',
        apiKey: API_KEY,
        logger: mocks.logger,
        fetcher: fetcher as unknown as typeof fetch,
      })).toBe('deleted')
    })

    it('falls back to the beta order when the one-call delete is refused', async () => {
      const order: string[] = []
      let listed = 0
      const fetcher = vi.fn(async (url: FetchInput, init?: RequestInit) => {
        const headers = init?.headers as Record<string, string>
        const isBeta = headers['anthropic-beta'] === 'skills-2025-10-02'

        order.push(`${init?.method} ${String(url).replace('https://api.anthropic.com/v1', '')}${isBeta ? '' : ' (current)'}`)

        if (!isBeta) {
          return jsonResponse({
            type: 'error',
            error: { type: 'invalid_request_error', message: 'skill_01' },
          }, 400)
        }

        if (init?.method === 'GET') {
          listed += 1

          return jsonResponse({
            data: listed === 1 ? [{ version: '1' }, { version: '2' }] : [],
          })
        }

        return emptyResponse()
      })

      const outcome = await deleteProviderSkill({
        providerSkillId: 'skill_01',
        apiKey: API_KEY,
        logger: mocks.logger,
        fetcher: fetcher as unknown as typeof fetch,
      })

      expect(outcome).toBe('deleted')
      expect(order).toEqual([
        'DELETE /skills/skill_01 (current)',
        'GET /skills/skill_01/versions?limit=100',
        'DELETE /skills/skill_01/versions/1',
        'DELETE /skills/skill_01/versions/2',
        'GET /skills/skill_01/versions?limit=100',
        'DELETE /skills/skill_01',
      ])

      const logged = JSON.stringify(mocks.logger.set.mock.calls)

      expect(logged).toContain('"step":"skill-delete"')
      expect(logged).toContain('"errorType":"invalid_request_error"')
      expect(logged).not.toContain('skill_01')
    })

    it('logs the failing step and status, never the id or the key', async () => {
      const fetcher = vi.fn(async (url: FetchInput, init?: RequestInit) => {
        const headers = init?.headers as Record<string, string>

        if (!headers['anthropic-beta']) {
          return emptyResponse(400)
        }

        if (init?.method === 'GET') {
          return jsonResponse({ data: [{ version: '1' }] })
        }

        return jsonResponse({
          error: { type: 'api_error', message: 'skill_01 failed' },
        }, 500)
      })

      expect(await deleteProviderSkill({
        providerSkillId: 'skill_01',
        apiKey: API_KEY,
        logger: mocks.logger,
        fetcher: fetcher as unknown as typeof fetch,
      })).toBe('failed')

      const logged = JSON.stringify(mocks.logger.set.mock.calls)

      expect(logged).toContain('"step":"version-delete"')
      expect(logged).toContain('"status":500')
      expect(logged).toContain('"errorType":"api_error"')
      expect(logged).not.toContain('skill_01')
      expect(logged).not.toContain(API_KEY)
    })

    it('reads a 404 as already gone', async () => {
      const fetcher = vi.fn(async () => emptyResponse(404))

      expect(await deleteProviderSkill({
        providerSkillId: 'skill_01',
        apiKey: API_KEY,
        logger: mocks.logger,
        fetcher: fetcher as unknown as typeof fetch,
      })).toBe('already-gone')
    })

    it('reports a failure and never throws', async () => {
      const fetcher = vi.fn(async () => {
        throw new Error('timeout')
      })

      expect(await deleteProviderSkill({
        providerSkillId: 'skill_01',
        apiKey: API_KEY,
        logger: mocks.logger,
        fetcher: fetcher as unknown as typeof fetch,
      })).toBe('failed')
      expect(mocks.logger.set).toHaveBeenCalled()
      expect(JSON.stringify(mocks.logger.set.mock.calls)).not.toContain(API_KEY)
    })

    it.each(['.', '..', '...', 'a/b', 'a%2Fb', ''])(
      'refuses the id %j without a request',
      async (providerSkillId) => {
        const fetcher = vi.fn()

        expect(await deleteProviderSkill({
          providerSkillId,
          apiKey: API_KEY,
          logger: mocks.logger,
          fetcher: fetcher as unknown as typeof fetch,
        })).toBe('failed')
        expect(fetcher).not.toHaveBeenCalled()
      },
    )

    it('never follows a dot-only version from the listing', async () => {
      let listed = 0
      const urls: string[] = []
      const fetcher = vi.fn(async (url: FetchInput, init?: RequestInit) => {
        urls.push(`${init?.method} ${String(url)}`)

        const headers = init?.headers as Record<string, string>

        if (!headers['anthropic-beta']) {
          return emptyResponse(400)
        }

        if (init?.method === 'GET') {
          listed += 1

          return jsonResponse({
            data: listed === 1 ? [{ version: '..' }, { version: '7' }] : [],
          })
        }

        return emptyResponse()
      })

      await deleteProviderSkill({
        providerSkillId: 'skill_01',
        apiKey: API_KEY,
        logger: mocks.logger,
        fetcher: fetcher as unknown as typeof fetch,
      })

      expect(urls.some(url => url.includes('/..'))).toBe(false)
      expect(urls).toContain(
        'DELETE https://api.anthropic.com/v1/skills/skill_01/versions/7',
      )
    })

    it('deletes an upload whose id is not a plain identifier', async () => {
      const skill = await seedScriptSkill()
      const uploader = vi.fn(async () => {
        return { providerSkillId: '..', latestVersion: '1759178010' }
      })

      await expect(ensureProviderSkill({
        db: testDb.db,
        bucket,
        userId,
        skill,
        apiKey: API_KEY,
        logger: mocks.logger,
        uploader,
      })).rejects.toMatchObject({ status: 502 })
      expect((await loadOwnedSkill(testDb.db, userId, skill.id))
        .providerSkillId).toBeNull()
    })

    it('logs the error kind, never the provider text', async () => {
      const skill = await seedScriptSkill()
      const secret = 'name: my-private-skill description: confidential'
      const uploader = vi.fn(async () => {
        throw new Error(`Invalid frontmatter: ${secret}`)
      })

      await expect(ensureProviderSkill({
        db: testDb.db,
        bucket,
        userId,
        skill,
        apiKey: API_KEY,
        logger: mocks.logger,
        uploader,
      })).rejects.toMatchObject({ status: 502 })

      const logged = JSON.stringify(mocks.logger.set.mock.calls)

      expect(logged).not.toContain('confidential')
      expect(logged).not.toContain('Invalid frontmatter')
      expect(logged).toContain('"errorName":"Error"')
    })

    it('refuses an id that is not a plain identifier', async () => {
      const fetcher = vi.fn()

      expect(await deleteProviderSkill({
        providerSkillId: '../files/abc',
        apiKey: API_KEY,
        logger: mocks.logger,
        fetcher: fetcher as unknown as typeof fetch,
      })).toBe('failed')
      expect(fetcher).not.toHaveBeenCalled()
    })
  })

  describe('removeProviderCopy', () => {
    it('clears the columns and stamps the deletion only when it is gone', async () => {
      const skill = await seedScriptSkill({
        providerSkillId: 'skill_01',
        providerSkillVersion: '1:1759178010',
        providerUploadedName: 'bsk-c-api',
      })
      const fetcher = vi.fn(async (_url: FetchInput, init?: RequestInit) => {
        return init?.method === 'GET'
          ? jsonResponse({ data: [] })
          : emptyResponse()
      })

      const outcome = await removeProviderCopy({
        db: testDb.db,
        userId,
        skill,
        apiKey: API_KEY,
        logger: mocks.logger,
        fetcher: fetcher as unknown as typeof fetch,
      })
      const stored = await loadOwnedSkill(testDb.db, userId, skill.id)

      expect(outcome).toBe('deleted')
      expect(stored.providerSkillId).toBeNull()
      expect(stored.providerUploadedName).toBeNull()
      expect(stored.providerDeletedAt).toBeInstanceOf(Date)
    })

    it('keeps the id when the delete fails, so it can be retried', async () => {
      const skill = await seedScriptSkill({
        providerSkillId: 'skill_01',
        providerSkillVersion: '1:1759178010',
        providerUploadedName: 'bsk-c-api',
      })
      const fetcher = vi.fn(async () => emptyResponse(500))

      const outcome = await removeProviderCopy({
        db: testDb.db,
        userId,
        skill,
        apiKey: API_KEY,
        logger: mocks.logger,
        fetcher: fetcher as unknown as typeof fetch,
      })
      const stored = await loadOwnedSkill(testDb.db, userId, skill.id)

      expect(outcome).toBe('failed')
      expect(stored.providerSkillId).toBe('skill_01')
      expect(stored.providerDeletedAt).toBeNull()
    })

    it('reports a missing key as a failure without a request', async () => {
      const skill = await seedScriptSkill({ providerSkillId: 'skill_01' })
      const fetcher = vi.fn()

      expect(await removeProviderCopy({
        db: testDb.db,
        userId,
        skill,
        apiKey: null,
        logger: mocks.logger,
        fetcher: fetcher as unknown as typeof fetch,
      })).toBe('failed')
      expect(fetcher).not.toHaveBeenCalled()
    })

    it('does nothing for a skill without a copy', async () => {
      const skill = await seedScriptSkill()
      const fetcher = vi.fn()

      expect(await removeProviderCopy({
        db: testDb.db,
        userId,
        skill,
        apiKey: API_KEY,
        logger: mocks.logger,
        fetcher: fetcher as unknown as typeof fetch,
      })).toBe('none')
      expect(fetcher).not.toHaveBeenCalled()
    })
  })

  describe('account purge and key removal', () => {
    beforeEach(() => {
      vi.stubGlobal('useDecryptText', async (value: string) => value)
    })

    async function seedAnthropicKey(owner: number) {
      await testDb.db.insert(schema.keys).values({
        userId: owner,
        provider: 'anthropic',
        apiKey: API_KEY,
      })
    }

    it('lists the live copies for the key removal warning', async () => {
      await seedScriptSkill({
        name: 'first-skill',
        providerSkillId: 'skill_01',
        providerUploadedName: 'name-at-upload',
      })
      await seedScriptSkill({ name: 'second-skill' })
      await seedScriptSkill({
        name: 'third-skill',
        providerSkillId: 'skill_03',
        providerDeletedAt: new Date(),
      })

      const live = await listLiveProviderCopies(testDb.db, userId)

      expect(live.map(copy => copy.name)).toEqual(['name-at-upload'])
    })

    it('deletes every copy of the user with the user key, and no other user\'s', async () => {
      const otherUserId = await seedUser(testDb.db, null)
      const first = await seedScriptSkill({
        name: 'first-skill',
        providerSkillId: 'skill_01',
      })
      const { skillId: otherSkillId } = await seedSkillWithFiles(
        testDb.db,
        bucket,
        {
          userId: otherUserId,
          files: { 'SKILL.md': SKILL_MD },
          skill: { providerSkillId: 'skill_other' },
        },
      )

      await seedAnthropicKey(userId)

      const fetcher = vi.fn(async (_url: FetchInput, init?: RequestInit) => {
        return init?.method === 'GET'
          ? jsonResponse({ data: [] })
          : emptyResponse()
      })
      const result = await removeAllProviderCopies({
        db: testDb.db,
        userId,
        logger: mocks.logger,
        fetcher: fetcher as unknown as typeof fetch,
      })
      const [otherRow] = await testDb.db.select()
        .from(schema.skills)
        .where(eq(schema.skills.id, otherSkillId))

      expect(result).toEqual({ attempted: 1, deleted: 1, failed: 0 })
      expect(fetcher.mock.calls.every(([url]) => {
        return !String(url).includes('skill_other')
      })).toBe(true)
      expect(otherRow?.providerSkillId).toBe('skill_other')
      expect((await loadOwnedSkill(testDb.db, userId, first.id))
        .providerSkillId).toBeNull()
    })

    it('counts a missing key as a failure and does not throw', async () => {
      await seedScriptSkill({ providerSkillId: 'skill_01' })

      const fetcher = vi.fn()
      const result = await removeAllProviderCopies({
        db: testDb.db,
        userId,
        logger: mocks.logger,
        fetcher: fetcher as unknown as typeof fetch,
      })

      expect(result).toEqual({ attempted: 1, deleted: 0, failed: 1 })
      expect(fetcher).not.toHaveBeenCalled()
    })
  })
})
