import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eq } from 'drizzle-orm'
import {
  createMemoryExtractionTestDb,
  seedUser,
} from '../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import * as schema from '~~/server/db/schema'

const mocks = vi.hoisted(() => {
  return {
    sendFeedbackEmail: vi.fn(),
    shipWideEvent: vi.fn(),
    storeFeedbackImages: vi.fn(),
    storageDelete: vi.fn(),
    logger: { set: vi.fn() },
  }
})

vi.mock('~~/server/utils/custom-db-types', async () => {
  const { skillPublicIdMockFactory } = await import(
    '../../setup/helpers/skills-public-id-mock'
  )

  return await skillPublicIdMockFactory()
})

vi.mock('~~/server/utils/evlog-drains', () => {
  return { shipWideEventToAxiom: mocks.shipWideEvent }
})

vi.mock('~~/server/utils/feedback/emails', async (importOriginal) => {
  return {
    ...await importOriginal<Record<string, unknown>>(),
    sendFeedbackEmail: mocks.sendFeedbackEmail,
  }
})

vi.mock('~~/server/utils/feedback/images', async (importOriginal) => {
  return {
    ...await importOriginal<Record<string, unknown>>(),
    storeFeedbackImages: mocks.storeFeedbackImages,
  }
})

const NOW = new Date('2026-12-14T12:00:00.000Z')
const SITE = 'https://besidka.com'

function secondsLater(seconds: number, from = NOW): Date {
  return new Date(from.getTime() + seconds * 1000)
}

const PNG_IMAGE = {
  bytes: new Uint8Array([1, 2, 3]),
  type: 'image/png' as const,
}

describe('feedback storage', () => {
  let testDb: MemoryExtractionTestDb
  let userId: number

  async function submit(
    values: Partial<Parameters<
      typeof import('~~/server/utils/feedback/submit').submitFeedback
    >[0]> = {},
  ) {
    const { submitFeedback } = await import('~~/server/utils/feedback/submit')

    return await submitFeedback({
      db: testDb.db,
      userId,
      channel: 'help',
      rating: null,
      message: '',
      name: null,
      siteUrl: SITE,
      logger: mocks.logger,
      now: NOW,
      ...values,
    })
  }

  async function caught(callback: () => Promise<unknown>): Promise<any> {
    try {
      await callback()
    } catch (exception) {
      return exception
    }

    throw new Error('Expected the call to throw')
  }

  function adminContext() {
    return {
      db: testDb.db,
      kv: { get: vi.fn(), put: vi.fn(), delete: vi.fn() },
      actor: { userId: 1, kind: 'ui' as const },
      rolloutEnabled: false,
      logger: mocks.logger,
      now: secondsLater(600),
    }
  }

  beforeEach(async () => {
    vi.resetModules()
    testDb = createMemoryExtractionTestDb()
    userId = await seedUser(testDb.db)
    Object.values(mocks).forEach((mock) => {
      if (typeof mock === 'function') {
        mock.mockReset()
      }
    })
    mocks.logger.set.mockReset()
    mocks.sendFeedbackEmail.mockResolvedValue(true)
    mocks.shipWideEvent.mockResolvedValue(undefined)
    mocks.storeFeedbackImages.mockImplementation(async (input: {
      images: unknown[]
    }) => {
      return {
        images: input.images.map((_image, index) => {
          return {
            name: `0000000${index}-0000-4000-8000-000000000000.png`,
            type: 'image/png',
            size: 3,
          }
        }),
        failed: 0,
        transformed: 0,
        transformSkipped: [],
      }
    })
    vi.stubGlobal('useDb', () => testDb.db)
    vi.stubGlobal('useFileStorage', () => ({ delete: mocks.storageDelete }))
  })

  afterEach(() => {
    testDb.close()
    vi.unstubAllGlobals()
  })

  describe('submitFeedback', () => {
    it('stores stars alone as closed, with no email', async () => {
      const result = await submit({ rating: 5 })

      expect(result).toMatchObject({
        hasRating: true,
        hasMessage: false,
        receiptSent: false,
        duplicate: false,
      })
      expect(result.reference).toMatch(/^fb_/)
      expect(mocks.sendFeedbackEmail).not.toHaveBeenCalled()

      const [row] = await testDb.db.select().from(schema.feedback)

      expect(row).toMatchObject({ status: 'closed', rating: 5 })
      expect(row!.closedAt).not.toBeNull()
    })

    it('emails the owner and the user for a message', async () => {
      const result = await submit({
        rating: 2,
        message: 'Export is broken',
        name: 'Ada',
      })

      expect(result.receiptSent).toBe(true)
      expect(mocks.sendFeedbackEmail).toHaveBeenCalledTimes(2)
      expect(mocks.sendFeedbackEmail.mock.calls.map((call) => {
        return call[0].kind
      })).toEqual(['owner', 'receipt'])
      expect(mocks.sendFeedbackEmail.mock.calls[1]![0].to)
        .toMatch(/@example\.test$/)

      const [row] = await testDb.db.select().from(schema.feedback)

      expect(row).toMatchObject({
        status: 'open',
        message: 'Export is broken',
        name: 'Ada',
      })
      expect(row!.receiptSentAt).not.toBeNull()
      expect(row!.ownerNotifiedAt).not.toBeNull()
    })

    it('never logs the text, the stars or the name', async () => {
      await submit({ rating: 1, message: 'secret words', name: 'Ada' })

      const logged = JSON.stringify(mocks.logger.set.mock.calls)

      expect(logged).not.toContain('secret words')
      expect(logged).not.toContain('Ada')
      expect(logged).not.toContain('"rating":1')
    })

    it('refuses a low rating without a message', async () => {
      const exception = await caught(() => submit({ rating: 1 }))

      expect(exception.status).toBe(400)
      expect(await testDb.db.select().from(schema.feedback)).toHaveLength(0)
    })

    it('stores screenshots only with a message', async () => {
      const withMessage = await submit({
        message: 'Look at this',
        images: [PNG_IMAGE, PNG_IMAGE],
      })

      expect(withMessage.imagesStored).toBe(2)
      expect(mocks.storeFeedbackImages).toHaveBeenCalledTimes(1)

      const starsOnly = await submit({
        rating: 4,
        images: [PNG_IMAGE],
        now: secondsLater(61),
      })

      expect(starsOnly).toMatchObject({ imagesStored: 0, imagesDropped: 1 })
      expect(mocks.storeFeedbackImages).toHaveBeenCalledTimes(1)
    })

    it('allows one a minute and ten a day', async () => {
      await submit({ rating: 3 })

      const tooSoon = await caught(() => {
        return submit({ rating: 4, now: secondsLater(30) })
      })

      expect(tooSoon.status).toBe(429)
      expect(tooSoon.retryAfter).toBe(30)

      for (let index = 1; index < 10; index += 1) {
        await submit({ rating: 4, now: secondsLater(index * 61) })
      }

      const capped = await caught(() => {
        return submit({ rating: 4, now: secondsLater(20 * 61) })
      })

      expect(capped.status).toBe(429)
      expect(capped.code ?? capped.data?.code).toBeDefined()
      expect(await testDb.db.select().from(schema.feedback)).toHaveLength(10)
    })

    it('reports the limit early through findFeedbackLimit', async () => {
      const { findFeedbackLimit } = await import(
        '~~/server/utils/feedback/submit'
      )

      expect(await findFeedbackLimit({ db: testDb.db, userId, now: NOW }))
        .toBeNull()

      await submit({ rating: 3 })

      expect(await findFeedbackLimit({
        db: testDb.db,
        userId,
        now: secondsLater(15),
      })).toEqual({ code: 'feedback_rate_limited', retryAfter: 45 })
    })

    it('returns the first result for a retried submission key', async () => {
      const first = await submit({
        message: 'Hello',
        submissionKey: 'key-12345678',
      })
      const retried = await submit({
        message: 'Hello',
        submissionKey: 'key-12345678',
        now: secondsLater(5),
      })

      expect(retried).toMatchObject({
        reference: first.reference,
        duplicate: true,
      })
      expect(await testDb.db.select().from(schema.feedback)).toHaveLength(1)
      expect(mocks.sendFeedbackEmail).toHaveBeenCalledTimes(2)
    })

    it('stores the submission when an email fails', async () => {
      mocks.sendFeedbackEmail.mockResolvedValue(false)

      const result = await submit({ message: 'Still saved' })

      expect(result.receiptSent).toBe(false)

      const [row] = await testDb.db.select().from(schema.feedback)

      expect(row!.receiptSentAt).toBeNull()
      expect(row!.ownerNotifiedAt).toBeNull()
    })
  })

  describe('rating history', () => {
    it('records first, up, down and same, and ships no ids', async () => {
      await submit({ rating: 2, message: 'Meh' })
      await submit({ rating: 5, now: secondsLater(61) })
      await submit({ rating: 3, now: secondsLater(122) })
      await submit({ rating: 3, now: secondsLater(183) })

      const history = await testDb.db
        .select()
        .from(schema.feedbackRatingHistory)
        .orderBy(schema.feedbackRatingHistory.id)

      expect(history.map((entry) => {
        return [entry.previousRating, entry.rating, entry.change]
      })).toEqual([
        [null, 2, 'first'],
        [2, 5, 'up'],
        [5, 3, 'down'],
        [3, 3, 'same'],
      ])

      const [current] = await testDb.db.select().from(schema.feedbackRatings)

      expect(current).toMatchObject({ userId, rating: 3 })

      const shipped = mocks.shipWideEvent.mock.calls.map((call) => {
        return call[0]
      })

      expect(shipped).toHaveLength(4)
      expect(shipped[1].attributes.feedbackRating).toMatchObject({
        stars: 5,
        previousStars: 2,
        change: 'up',
      })

      for (const event of shipped) {
        const serialized = JSON.stringify(event)

        expect(serialized).not.toContain('userId')
        expect(serialized).not.toContain('requestId')
        expect(event.timestamp).toMatch(/T\d{2}:00:00\.000Z$/)
      }
    })

    it('feeds the admin stats with changes and transitions', async () => {
      const otherUser = await seedUser(testDb.db)

      await submit({ rating: 2, message: 'Meh' })
      await submit({ rating: 5, now: secondsLater(61) })
      await submit({ rating: 4, userId: otherUser })
      await submit({ rating: 1, message: 'Worse', userId: otherUser, now: secondsLater(61) })

      const { getFeedbackStatsForAdmin } = await import(
        '~~/server/utils/feedback/admin'
      )
      const stats = await getFeedbackStatsForAdmin({
        db: testDb.db,
        now: secondsLater(300),
      })

      expect(stats.accounts).toBe(2)
      expect(stats.average).toBe(3)
      expect(stats.perStar.find(entry => entry.rating === 5)!.count).toBe(1)
      expect(stats.open).toBe(2)
      expect(stats.changes.allTime).toEqual({
        first: 2,
        up: 1,
        down: 1,
        same: 0,
      })
      expect(stats.changes.accountsChanged).toBe(2)
      expect(stats.changes.averageShift).toBe(0)
      expect(stats.transitions).toEqual(expect.arrayContaining([
        { from: 2, to: 5, count: 1 },
        { from: 4, to: 1, count: 1 },
      ]))
      expect(stats.recentChanges).toHaveLength(2)
      expect(stats.recentChanges[0]!.feedbackId).toMatch(/^fb_/)
    })
  })

  describe('closing and reopening', () => {
    it('reopens a closed feedback and clears closed_at', async () => {
      const sent = await submit({ rating: 4, message: 'Works well' })
      const { setFeedbackStatus, parseFeedbackReference } = await import(
        '~~/server/utils/feedback/admin'
      )
      const id = parseFeedbackReference(sent.reference)

      expect(await setFeedbackStatus(adminContext() as never, {
        id,
        status: 'closed',
      })).toEqual({ status: 'closed' })

      const [closed] = await testDb.db.select().from(schema.feedback)
        .where(eq(schema.feedback.id, id))

      expect(closed!.status).toBe('closed')
      expect(closed!.closedAt).not.toBeNull()

      expect(await setFeedbackStatus(adminContext() as never, {
        id,
        status: 'open',
      })).toEqual({ status: 'open' })

      const [reopened] = await testDb.db.select().from(schema.feedback)
        .where(eq(schema.feedback.id, id))

      expect(reopened!.status).toBe('open')
      expect(reopened!.closedAt).toBeNull()

      const audit = await testDb.db.select().from(schema.featureAuditLog)

      expect(audit.map(entry => entry.action))
        .toEqual(expect.arrayContaining(['feedback.close', 'feedback.reopen']))
    })

    it('changes nothing when the status is already set', async () => {
      const sent = await submit({ rating: 4, message: 'Works well' })
      const { setFeedbackStatus, parseFeedbackReference } = await import(
        '~~/server/utils/feedback/admin'
      )

      await setFeedbackStatus(adminContext() as never, {
        id: parseFeedbackReference(sent.reference),
        status: 'open',
      })

      const audit = await testDb.db.select().from(schema.featureAuditLog)

      expect(audit.map(entry => entry.action))
        .not.toContain('feedback.reopen')
    })
  })

  describe('deleting feedback', () => {
    it('rolls the current rating back to the previous entry', async () => {
      await submit({ rating: 2, message: 'Meh' })

      const second = await submit({ rating: 5, now: secondsLater(61) })
      const { deleteFeedbackForAdmin, parseFeedbackReference } = await import(
        '~~/server/utils/feedback/admin'
      )
      const result = await deleteFeedbackForAdmin(adminContext() as never, {
        id: parseFeedbackReference(second.reference),
      })

      expect(result).toEqual({ deleted: true, ratingRemoved: true })

      const [current] = await testDb.db.select().from(schema.feedbackRatings)

      expect(current!.rating).toBe(2)
      expect(await testDb.db.select().from(schema.feedbackRatingHistory))
        .toHaveLength(1)

      const audit = await testDb.db.select().from(schema.featureAuditLog)

      expect(audit.map(entry => entry.action)).toContain('feedback.delete')
    })

    it('removes the current rating when no history is left', async () => {
      const only = await submit({ rating: 4 })
      const { deleteFeedbackForAdmin, parseFeedbackReference } = await import(
        '~~/server/utils/feedback/admin'
      )

      await deleteFeedbackForAdmin(adminContext() as never, {
        id: parseFeedbackReference(only.reference),
      })

      expect(await testDb.db.select().from(schema.feedbackRatings))
        .toHaveLength(0)
    })

    it('purges everything an account left behind', async () => {
      await submit({ rating: 2, message: 'Look', images: [PNG_IMAGE] })
      await submit({ rating: 4, now: secondsLater(61) })

      const { purgeUserFeedback } = await import(
        '~~/server/utils/feedback/cleanup'
      )
      const result = await purgeUserFeedback(testDb.db, userId)

      expect(result).toEqual({ rows: 2, images: 1 })
      expect(mocks.storageDelete).toHaveBeenCalledWith([
        expect.stringMatching(/^feedback\/\d+\/.+\.png$/),
      ])
      expect(await testDb.db.select().from(schema.feedback)).toHaveLength(0)
      expect(await testDb.db.select().from(schema.feedbackRatings))
        .toHaveLength(0)
      expect(await testDb.db.select().from(schema.feedbackRatingHistory))
        .toHaveLength(0)
    })
  })

  describe('purging many rows', () => {
    it('deletes more rows than one D1 statement can bind', async () => {
      const { purgeUserFeedback } = await import(
        '~~/server/utils/feedback/cleanup'
      )

      for (let index = 0; index < 120; index++) {
        await testDb.db.insert(schema.feedback).values({
          userId,
          channel: 'help',
          message: `Row ${index}`,
          status: 'closed',
          createdAt: NOW,
          updatedAt: NOW,
          closedAt: NOW,
        })
      }

      const batch = vi.spyOn(testDb.db, 'batch')
      const result = await purgeUserFeedback(testDb.db, userId)

      expect(result.rows).toBe(120)
      expect(await testDb.db.select().from(schema.feedback)).toHaveLength(0)
      expect(batch.mock.calls.length).toBeGreaterThanOrEqual(4)
      batch.mockRestore()
    })
  })

  describe('retention sweep', () => {
    it('drops old screenshots, closes old rows and deletes expired ones', async () => {
      const { sweepFeedbackRetention } = await import(
        '~~/server/utils/feedback/cleanup'
      )
      const yearAndDay = 366 * 24 * 60 * 60
      const image = [{
        name: '00000000-0000-4000-8000-000000000000.png',
        type: 'image/png' as const,
        size: 3,
      }]
      const base = {
        userId,
        channel: 'help' as const,
        message: 'Hi',
        updatedAt: NOW,
      }
      const [closedWithImages] = await testDb.db.insert(schema.feedback)
        .values({
          ...base,
          createdAt: secondsLater(-100 * 24 * 60 * 60),
          status: 'closed',
          closedAt: secondsLater(-91 * 24 * 60 * 60),
          images: image,
        })
        .returning({ id: schema.feedback.id })
      const [staleOpen] = await testDb.db.insert(schema.feedback)
        .values({
          ...base,
          createdAt: secondsLater(-yearAndDay),
          status: 'open',
        })
        .returning({ id: schema.feedback.id })
      const [expired] = await testDb.db.insert(schema.feedback)
        .values({
          ...base,
          createdAt: secondsLater(-2 * yearAndDay),
          status: 'closed',
          closedAt: secondsLater(-yearAndDay),
        })
        .returning({ id: schema.feedback.id })
      const [recent] = await testDb.db.insert(schema.feedback)
        .values({
          ...base,
          createdAt: secondsLater(-10 * 24 * 60 * 60),
          status: 'closed',
          closedAt: secondsLater(-5 * 24 * 60 * 60),
          images: image,
        })
        .returning({ id: schema.feedback.id })

      const result = await sweepFeedbackRetention({ db: testDb.db, now: NOW })

      expect(result).toEqual({
        screenshotsDeleted: 1,
        autoClosed: 1,
        rowsDeleted: 1,
      })

      const rows = await testDb.db.select().from(schema.feedback)
      const byId = new Map(rows.map(row => [row.id, row]))

      expect(byId.get(closedWithImages!.id)!.images).toBeNull()
      expect(byId.get(closedWithImages!.id)!.imagesDeletedAt).not.toBeNull()
      expect(byId.get(staleOpen!.id)!.status).toBe('closed')
      expect(byId.has(expired!.id)).toBe(false)
      expect(byId.get(recent!.id)!.images).toHaveLength(1)

      const [stillThere] = await testDb.db
        .select()
        .from(schema.feedback)
        .where(eq(schema.feedback.id, recent!.id))

      expect(stillThere).toBeDefined()
    })
  })
})
