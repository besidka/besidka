import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  refreshProjectActivityAt,
} from '../../../server/utils/projects/activity'
import {
  createMemoryExtractionTestDb,
  seedChat,
  seedProject,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'

describe('refreshProjectActivityAt', () => {
  let testDb: MemoryExtractionTestDb

  beforeEach(() => {
    testDb = createMemoryExtractionTestDb()
  })

  afterEach(() => {
    testDb.close()
  })

  it('recomputes project activity from the latest remaining chat or project creation time', async () => {
    const { db } = testDb
    const userId = await seedUser(db)
    const latestAt = new Date('2026-03-11T08:00:00.000Z')
    const createdAt = new Date('2026-03-02T08:00:00.000Z')
    const withChats = await seedProject(db, userId)
    const empty = await seedProject(db, userId, { createdAt })
    const foreign = await seedProject(db, await seedUser(db), { createdAt })

    await seedChat(db, userId, { projectId: withChats, activityAt: latestAt })
    await seedChat(db, userId, { projectId: withChats, activityAt: createdAt })
    await refreshProjectActivityAt(
      [withChats, empty, withChats, foreign, null, undefined],
      userId,
      db,
    )

    const activityOf = async (id: string) => {
      return (await db.query.projects.findFirst({ where: { id } }))!.activityAt
    }

    expect(await activityOf(withChats)).toEqual(latestAt)
    expect(await activityOf(empty)).toEqual(createdAt)
    expect(await activityOf(foreign)).not.toEqual(createdAt)
  })
})
