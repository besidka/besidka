import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as schema from '~~/server/db/schema'
import {
  loadAutoWebSearchFeedbackStats,
} from '~~/server/utils/chats/auto-web-search-feedback-stats'
import {
  createMemoryExtractionTestDb,
  seedChat,
  seedUser,
} from '../../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../../setup/helpers/memory-extraction-db'

describe('loadAutoWebSearchFeedbackStats', () => {
  let testDb: MemoryExtractionTestDb

  beforeEach(() => {
    testDb = createMemoryExtractionTestDb()
  })

  afterEach(() => {
    testDb.close()
  })

  it('links each answer to its chat and keeps deleted chats', async () => {
    const userId = await seedUser(testDb.db)
    const chat = await seedChat(testDb.db, userId)

    await testDb.db.insert(schema.autoWebSearchFeedback).values([
      {
        userId,
        chatId: chat.id,
        messageId: 'message-1',
        verdict: 'fine',
        outcome: 'skipped',
        searched: 'false',
        searchProvider: 'brave',
      },
      {
        userId,
        chatId: 'gone',
        messageId: 'message-2',
        verdict: 'should-search',
        outcome: 'searched',
        searched: 'false',
      },
    ])

    const stats = await loadAutoWebSearchFeedbackStats(testDb.db, 30)
    const bySlug = Object.fromEntries(stats.recent.map((row) => {
      return [row.messageId, row.chatSlug]
    }))

    expect(bySlug).toEqual({
      'message-1': chat.slug,
      'message-2': null,
    })
    expect(stats.totals).toEqual({ shouldSearch: 1, fine: 1 })
  })
})
