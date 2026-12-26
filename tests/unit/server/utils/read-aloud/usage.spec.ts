import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatContextTestDb } from '~~/tests/setup/helpers/chat-context-db'
import { createChatContextTestDb } from '~~/tests/setup/helpers/chat-context-db'

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { publicIdMockFactory } = await import(
    '~~/tests/setup/helpers/public-id-mock'
  )

  return await publicIdMockFactory()
})

const { recordReadAloudUsage } = await import(
  '~~/server/utils/read-aloud/usage'
)

const usage = {
  model: 'gemini-3.8-flash-lite-tts',
  route: 'google' as const,
  characters: 100,
  seconds: 7.5,
  requests: 1,
  cost: 0.002,
}

let testDb: ChatContextTestDb

beforeEach(() => {
  testDb = createChatContextTestDb()
  testDb.insertChat({ id: 1, userId: 7, slug: 'a' })
  testDb.insertMessage({ id: 1, chatId: 1, role: 'assistant', parts: [] })
  testDb.insertMessage({ id: 2, chatId: 1, role: 'assistant', parts: [] })
})

afterEach(() => {
  testDb.sqlite.close()
})

describe('recordReadAloudUsage', () => {
  it('adds the pieces of each model to the message only', async () => {
    const db = testDb.db as unknown as Parameters<
      typeof recordReadAloudUsage
    >[0]
    const other = {
      ...usage,
      model: 'openrouter:google/gemini-3.8-flash-lite-tts',
      route: 'openrouter' as const,
    }

    await recordReadAloudUsage(db, 'pub-1', usage)
    await recordReadAloudUsage(db, 'pub-1', usage)
    await recordReadAloudUsage(db, 'pub-1', other)

    const rows = testDb.sqlite.prepare(
      'select read_aloud from messages order by id',
    ).all() as { read_aloud: string | null }[]

    expect(JSON.parse(rows[0]!.read_aloud!)).toEqual({
      [usage.model]: {
        route: 'google',
        characters: 200,
        seconds: 15,
        requests: 2,
        cost: 0.004,
      },
      [other.model]: {
        route: 'openrouter',
        characters: 100,
        seconds: 7.5,
        requests: 1,
        cost: 0.002,
      },
    })
    expect(rows[1]!.read_aloud).toBeNull()
  })
})
