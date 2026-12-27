import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GOOGLE_BYO_KEY_PROVIDER } from '#shared/utils/google-byo'
import { enabledGateways, providerMeta } from '#shared/utils/provider-meta'
import {
  isGeminiKeyPaidTier,
  listKeyProviders,
  personalKeyScope,
  readApiKey,
  spaceKeyScope,
  resolveGoogleOAuthClient,
  resolveKey,
} from '~~/server/utils/keys/resolver'
import type {
  KeyScope,
  UsableKeyProviderId,
} from '~~/server/utils/keys/resolver'

interface KeyRow {
  userId: number
  provider: string
  apiKey: string
  paidTierConfirmedAt?: Date | null
}

const decrypt = vi.fn(async (value: string) => {
  return value.replace('encrypted:', '')
})

function createDb(rows: KeyRow[]) {
  const findFirst = vi.fn(async ({ where }: {
    where: { userId: number, provider: string }
  }) => {
    return rows.find((row) => {
      return row.userId === where.userId && row.provider === where.provider
    })
  })
  const findMany = vi.fn(async ({ where }: {
    where: { userId: number, provider?: { in: string[] } }
  }) => {
    return rows.filter((row) => {
      return row.userId === where.userId
        && (!where.provider || where.provider.in.includes(row.provider))
    })
  })

  return {
    db: { query: { keys: { findFirst, findMany } } } as unknown as NonNullable<
      Parameters<typeof resolveKey>[0]['db']
    >,
    findFirst,
    findMany,
  }
}

function keyRow(provider: string, userId = 7): KeyRow {
  return { userId, provider, apiKey: `encrypted:${provider}-${userId}` }
}

const scope = personalKeyScope(7)

beforeEach(() => {
  decrypt.mockClear()
  vi.stubGlobal('useDecryptText', decrypt)
})

describe('personalKeyScope', () => {
  it('takes the id of a session and the id of a row', () => {
    expect(personalKeyScope('7')).toEqual(personalKeyScope(7))
    expect(personalKeyScope(7)).toEqual({
      userId: 7,
      space: { type: 'personal' },
    })
  })
})

describe('resolveKey', () => {
  it.each([
    ['openai', 'model'],
    ['anthropic', 'model'],
    ['google', 'model'],
    ['xai', 'model'],
    ['deepseek', 'model'],
    ['moonshotai', 'model'],
    ['qwen', 'model'],
    ['vercel-gateway', 'gateway'],
    ['cloudflare-gateway', 'gateway'],
    ['openrouter', 'gateway'],
    ['brave', 'search'],
    ['exa', 'search'],
    ['typesafe', 'checks'],
  ] as const)('finds the %s key as a %s key', async (provider, kind) => {
    const { db } = createDb([keyRow(provider)])
    const key = await resolveKey({ db, scope, provider })

    expect(key).toMatchObject({
      provider,
      kind,
      owner: { type: 'user', id: 7 },
    })
    expect(await key!.decrypt()).toBe(`${provider}-7`)
  })

  it('names every gateway of the app a gateway key', async () => {
    for (const gatewayId of enabledGateways) {
      const provider = providerMeta[gatewayId]!
        .keyProviderId as UsableKeyProviderId
      const { db } = createDb([keyRow(provider)])

      expect((await resolveKey({ db, scope, provider }))?.kind)
        .toBe('gateway')
    }
  })

  it('never answers with the key of another provider or kind', async () => {
    const { db } = createDb([
      keyRow('openrouter'),
      keyRow('vercel-gateway'),
      keyRow('anthropic'),
    ])

    expect(await resolveKey({ db, scope, provider: 'openai' })).toBeNull()
    expect(await resolveKey({
      db,
      scope,
      provider: 'cloudflare-gateway',
    })).toBeNull()
  })

  it('never answers with the key of another user', async () => {
    const { db } = createDb([keyRow('openai', 8)])

    expect(await resolveKey({ db, scope, provider: 'openai' })).toBeNull()
  })

  it('decrypts only when asked and keeps the value out of a log', async () => {
    const { db } = createDb([keyRow('openai')])
    const key = await resolveKey({ db, scope, provider: 'openai' })

    expect(decrypt).not.toHaveBeenCalled()
    expect(JSON.parse(JSON.stringify(key))).toEqual({
      provider: 'openai',
      kind: 'model',
      owner: { type: 'user', id: 7 },
    })

    await key!.decrypt()

    expect(decrypt).toHaveBeenCalledOnce()
  })

  it.each([
    GOOGLE_BYO_KEY_PROVIDER,
    'constructor',
    'unknown',
  ])('refuses %s without a read', async (provider) => {
    const { db, findFirst } = createDb([keyRow(provider)])

    expect(await resolveKey({
      db,
      scope,
      provider: provider as UsableKeyProviderId,
    })).toBeNull()
    expect(findFirst).not.toHaveBeenCalled()
  })

  it('fails for a space it does not know', async () => {
    const { db, findFirst } = createDb([keyRow('openai')])
    const otherSpace = {
      userId: 7,
      space: { type: 'team' },
    } as unknown as KeyScope

    await expect(resolveKey({ db, scope: otherSpace, provider: 'openai' }))
      .rejects.toThrow('This space has no keys.')
    await expect(listKeyProviders({ db, scope: otherSpace }))
      .rejects.toThrow('This space has no keys.')
    await expect(isGeminiKeyPaidTier({ db, scope: otherSpace }))
      .rejects.toThrow('This space has no keys.')
    expect(findFirst).not.toHaveBeenCalled()
  })

  it('has no key for an organization and never tries the personal one',
    async () => {
      const { db, findFirst } = createDb([keyRow('openai')])
      const organization = spaceKeyScope(7, 3)

      expect(await resolveKey({
        db, scope: organization, provider: 'openai',
      })).toBeNull()
      expect(await listKeyProviders({ db, scope: organization }))
        .toEqual(new Set())
      expect(await isGeminiKeyPaidTier({ db, scope: organization })).toBe(false)
      expect(findFirst).not.toHaveBeenCalled()
      expect(spaceKeyScope(7, null)).toEqual(scope)
    })

  it('uses the database of the request when none is given', async () => {
    const { db } = createDb([keyRow('exa')])

    vi.stubGlobal('useDb', () => db)

    expect(await readApiKey({ scope, provider: 'exa' })).toBe('exa-7')
  })
})

describe('readApiKey', () => {
  it('gives the plain key, or null without one', async () => {
    const { db } = createDb([keyRow('brave')])

    expect(await readApiKey({ db, scope, provider: 'brave' })).toBe('brave-7')
    expect(await readApiKey({ db, scope, provider: 'exa' })).toBeNull()
  })

  it('lets a failed read and a failed decryption through', async () => {
    const { db, findFirst } = createDb([keyRow('brave')])

    decrypt.mockRejectedValueOnce(new Error('bad key'))

    await expect(readApiKey({ db, scope, provider: 'brave' }))
      .rejects.toThrow('bad key')

    findFirst.mockRejectedValueOnce(new Error('D1 down'))

    await expect(readApiKey({ db, scope, provider: 'brave' }))
      .rejects.toThrow('D1 down')
  })
})

describe('listKeyProviders', () => {
  it('lists the providers of this user without a key value', async () => {
    const { db, findMany } = createDb([
      keyRow('openai'),
      keyRow('exa'),
      keyRow('xai', 8),
    ])

    expect(await listKeyProviders({ db, scope }))
      .toEqual(new Set(['openai', 'exa']))
    expect(await listKeyProviders({ db, scope, providers: ['exa', 'brave'] }))
      .toEqual(new Set(['exa']))
    expect(findMany).toHaveBeenCalledWith({
      where: { userId: 7 },
      columns: { provider: true },
    })
    expect(decrypt).not.toHaveBeenCalled()
  })
})

describe('isGeminiKeyPaidTier', () => {
  it('reads the fact from the Gemini key of this user', async () => {
    const confirmed = {
      ...keyRow('google'),
      paidTierConfirmedAt: new Date(),
    }

    expect(await isGeminiKeyPaidTier({
      db: createDb([confirmed]).db,
      scope,
    })).toBe(true)
    expect(await isGeminiKeyPaidTier({
      db: createDb([keyRow('google')]).db,
      scope,
    })).toBe(false)
    expect(await isGeminiKeyPaidTier({
      db: createDb([{ ...confirmed, userId: 8 }]).db,
      scope,
    })).toBe(false)
  })
})

describe('resolveGoogleOAuthClient', () => {
  it('reads only the OAuth client of the user', async () => {
    const { db } = createDb([keyRow('google'), keyRow('openai')])

    expect(await resolveGoogleOAuthClient({ db, userId: 7 })).toBeNull()

    const own = createDb([keyRow(GOOGLE_BYO_KEY_PROVIDER)])
    const client = await resolveGoogleOAuthClient({ db: own.db, userId: 7 })

    expect(await client!.decrypt()).toBe(`${GOOGLE_BYO_KEY_PROVIDER}-7`)
  })
})
