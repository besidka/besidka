import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as schema from '~~/server/db/schema'
import { findPreviousConsent } from '~~/server/utils/oauth/previous-consent'
import type { OAuthClientIdentity } from '~~/server/utils/oauth/revoke-superseded-clients'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { skillPublicIdMockFactory } = await import(
    '../../setup/helpers/skills-public-id-mock'
  )

  return await skillPublicIdMockFactory()
})

const CALLBACK = 'https://claude.ai/api/mcp/auth_callback'

function day(number: number): Date {
  return new Date(Date.UTC(2026, 11, number))
}

describe('findPreviousConsent', () => {
  let testDb: MemoryExtractionTestDb
  let userId: number

  async function seedClient(
    clientId: string,
    input: {
      name?: string
      redirectUris?: string[]
      createdAt?: Date
      disabled?: boolean
    } = {},
  ): Promise<OAuthClientIdentity> {
    const client = {
      clientId,
      name: input.name ?? 'Claude',
      redirectUris: input.redirectUris ?? [CALLBACK],
      createdAt: input.createdAt ?? day(1),
    }

    await testDb.db.insert(schema.oauthClients).values({
      ...client,
      disabled: input.disabled ?? false,
    })

    return client
  }

  async function seedConsent(
    clientId: string,
    scopes: unknown,
    input: { userId?: number, updatedAt?: Date } = {},
  ) {
    await testDb.db.insert(schema.oauthConsents).values({
      clientId,
      userId: input.userId ?? userId,
      scopes,
      createdAt: day(1),
      updatedAt: input.updatedAt ?? day(1),
    })
  }

  function find(current: OAuthClientIdentity) {
    return findPreviousConsent(testDb.db as never, userId, current)
  }

  beforeEach(async () => {
    testDb = createMemoryExtractionTestDb()
    userId = await seedUser(testDb.db)
  })

  afterEach(() => {
    testDb.close()
  })

  it('returns null for a first connection', async () => {
    expect(await find(await seedClient('new'))).toBeNull()
  })

  it('prefers the consent of the same client over a newer match',
    async () => {
      const current = await seedClient('current', { createdAt: day(5) })

      await seedClient('older')
      await seedConsent('current', JSON.stringify(['chats:read']))
      await seedConsent('older', ['chats:write'], { updatedAt: day(6) })

      expect(await find(current)).toEqual({
        isSameClient: true,
        scopes: ['chats:read'],
      })
    })

  it('finds the consent of the same client behind many newer ones',
    async () => {
      const current = await seedClient('current')

      await seedConsent('current', ['chats:write'])

      for (let index = 0; index < 60; index++) {
        await seedClient(`other-${index}`, { name: 'Cursor' })
        await seedConsent(`other-${index}`, [], { updatedAt: day(2) })
      }

      expect(await find(current)).toEqual({
        isSameClient: true,
        scopes: ['chats:write'],
      })
    })

  it('uses the newest consent of earlier clients of the same app',
    async () => {
      const current = await seedClient('current', { createdAt: day(5) })

      await seedClient('first', { createdAt: day(1) })
      await seedClient('second', { createdAt: day(2) })
      await seedConsent('second', ['chats:read'], { updatedAt: day(3) })
      await seedConsent('first', ['files:read'], { updatedAt: day(4) })

      expect(await find(current)).toEqual({
        isSameClient: false,
        scopes: ['files:read'],
      })
    })

  it.each([
    ['another name', { name: 'Cursor' }],
    ['another redirect URI', { redirectUris: ['https://evil.example/cb'] }],
    ['one more redirect URI', {
      redirectUris: [CALLBACK, 'https://evil.example/cb'],
    }],
    ['a later registration', { createdAt: day(9) }],
    ['the same name that Besidka disabled', { disabled: true }],
  ])('ignores a client with %s', async (_label, patch) => {
    const current = await seedClient('current', { createdAt: day(5) })

    await seedClient('other', patch)
    await seedConsent('other', ['chats:write'])

    expect(await find(current)).toBeNull()
  })

  it('never reads the consent of another user', async () => {
    const otherUserId = await seedUser(testDb.db)
    const current = await seedClient('current', { createdAt: day(5) })

    await seedClient('older')
    await seedConsent('current', ['chats:write'], { userId: otherUserId })
    await seedConsent('older', ['chats:write'], { userId: otherUserId })

    expect(await find(current)).toBeNull()
  })
})
