import { describe, expect, it, vi } from 'vitest'

import {
  countSavedKeysByProvider,
} from '~~/server/utils/analytics/key-provider-stats'

function createDb(
  rows: Array<{ provider: string, keys: number }>,
  users: number,
) {
  return {
    select: vi.fn(() => {
      return {
        from: vi.fn(() => {
          return {
            where: vi.fn(() => {
              const usersQuery = Promise.resolve([{ users }])

              return Object.assign(usersQuery, {
                groupBy: vi.fn(async () => {
                  return rows
                }),
              })
            }),
          }
        }),
      }
    }),
  }
}

describe('countSavedKeysByProvider', () => {
  it('maps provider ids, sorts by keys and drops zero rows', async () => {
    const db = createDb([
      { provider: 'qwen', keys: 1 },
      { provider: 'google', keys: 35 },
      { provider: 'brave', keys: 0 },
      { provider: 'openai', keys: 28 },
      { provider: 'exa', keys: 1 },
      { provider: 'vercel-gateway', keys: 2 },
    ], 89)

    const result = await countSavedKeysByProvider(db as never)

    expect(result).toEqual({
      providers: [
        { provider: 'google', keys: 35 },
        { provider: 'openai', keys: 28 },
        { provider: 'vercel', keys: 2 },
        { provider: 'exa', keys: 1 },
        { provider: 'qwen', keys: 1 },
      ],
      users: 89,
    })
  })
})
