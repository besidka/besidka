import { useRuntimeConfig } from '#app/nuxt'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReservationInput } from '~~/server/utils/site/spending'
import * as schema from '~~/server/db/schema'
import { anonymizeKeyUsage } from '~~/server/utils/keys/usage'
import {
  organizationKeyScope,
  personalKeyScope,
} from '~~/server/utils/keys/resolver'
import { stopSiteOffers } from '~~/server/utils/site/offer-stop'
import {
  bookExpiredReservations,
  deleteOldUsageMarks,
  readOfferedModelStates,
  releaseReservation,
  reserveSpending,
  settleReservation,
} from '~~/server/utils/site/spending'
import {
  createMemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'
import type {
  MemoryExtractionTestDb,
} from '../../setup/helpers/memory-extraction-db'

const mocks = vi.hoisted(() => ({ sendEmail: vi.fn() }))

vi.mock('~~/server/utils/email-template', () => ({
  renderTemplateEmail: async ({ props }: { props: unknown }) => {
    return { html: JSON.stringify(props), text: '' }
  },
  sendRenderedEmail: mocks.sendEmail,
}))

const NOW = new Date('2027-01-10T12:00:00Z')
const TOMORROW = new Date('2027-01-11T00:00:00Z')
const HOUR_IN_MS = 60 * 60 * 1000

interface SpenderInput {
  userId?: number
  network?: string
  mailbox?: string
}

describe('the spending limits of free offers', () => {
  let testDb: MemoryExtractionTestDb
  let kvPut: ReturnType<typeof vi.fn>

  function db() {
    return testDb.db
  }

  async function createOffer(
    values: Partial<typeof schema.siteOffers.$inferInsert> = {},
  ): Promise<number> {
    const [offer] = await db().insert(schema.siteOffers).values({
      provider: 'anthropic',
      isOpen: true,
      personDailyLimit: 0.05,
      networkDailyLimit: 1,
      siteDailyLimit: 0.1,
      totalLimit: 0.2,
      ...values,
    }).returning()

    return offer!.id
  }

  function reserve(
    offerId: number,
    { userId = 1, network, mailbox, scope, ...rest }: SpenderInput
      & Partial<ReservationInput> = {},
    now = NOW,
  ): Promise<number> {
    return reserveSpending(db(), {
      scope: {
        ...scope ?? personalKeyScope(userId),
        readSiteMarks: async day => ({
          network: `${day} ${network ?? `network of ${userId}`}`,
          mailbox: `${day} ${mailbox ?? `mailbox of ${userId}`}`,
        }),
      },
      offerId,
      feature: 'chat',
      provider: 'anthropic',
      model: 'claude-haiku-5-5',
      cost: 0.02,
      minimumCost: 0.005,
      ...rest,
    }, now)
  }

  async function spend(
    offerId: number,
    cost: number,
    { now = NOW, ...spender }: SpenderInput & { now?: Date } = {},
  ): Promise<void> {
    const id = await reserve(offerId, { ...spender, cost }, now)

    await settleReservation(db(), { id, offerId }, {
      cost, inputTokens: 100, outputTokens: 10, isEstimated: false,
    }, now)
  }

  async function readSpending(offerId: number) {
    const rows = await db().select().from(schema.siteOfferSpending)
      .where(eq(schema.siteOfferSpending.offerId, offerId))

    return Object.fromEntries(rows.map(({ cost, period }) => {
      return [period, Number(cost.toFixed(6))]
    }))
  }

  function readReservations() {
    return db().select().from(schema.siteUsageReservations)
  }

  function sentSubjects(): string[] {
    return mocks.sendEmail.mock.calls.map(([{ subject }]) => subject)
  }

  beforeEach(() => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] })
    mocks.sendEmail.mockReset()
    kvPut = vi.fn()
    testDb = createMemoryExtractionTestDb()
    vi.stubGlobal('useKV', () => ({ get: async () => null, put: kvPut }))
    Object.assign(useRuntimeConfig(), { encryptionKey: 'made-up' })
    Object.assign(useRuntimeConfig().public, {
      baseUrl: 'https://besidka.com', supportEmail: 'owner@example.com',
    })
  })

  afterEach(() => {
    testDb.close()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('puts the real cost in the place of the reservation', async () => {
    const offerId = await createOffer()
    const id = await reserve(offerId, { cost: 0.04 })

    await settleReservation(db(), { id, offerId }, {
      cost: 0.001, inputTokens: 900, outputTokens: 20, isEstimated: false,
    }, NOW)

    expect(await readReservations()).toEqual([])
    expect(await readSpending(offerId))
      .toEqual({ '2027-01-10': 0.001, 'total': 0.001 })
    expect(await db().select().from(schema.keyUsageDaily)).toEqual([
      expect.objectContaining({
        payerType: 'offer',
        payerId: offerId,
        userId: 1,
        day: '2027-01-10',
        feature: 'chat',
        model: 'claude-haiku-5-5',
        requests: 1,
        inputTokens: 900,
        outputTokens: 20,
        cost: 0.001,
        estimatedRequests: 0,
      }),
    ])
  })

  it('counts a request once, however often it ends', async () => {
    const offerId = await createOffer()
    const id = await reserve(offerId)
    const request = {
      cost: 0.01, inputTokens: 1, outputTokens: 1, isEstimated: false,
    }

    await settleReservation(db(), { id, offerId }, request, NOW)
    await settleReservation(db(), { id, offerId }, request, NOW)

    expect(await readSpending(offerId))
      .toEqual({ '2027-01-10': 0.01, 'total': 0.01 })
  })

  it('counts nothing for a request that the provider refused', async () => {
    const offerId = await createOffer()

    await releaseReservation(db(), await reserve(offerId))

    expect(await readReservations()).toEqual([])
    expect(await readSpending(offerId)).toEqual({})
  })

  it('never lets requests at the same time past a limit', async () => {
    const offerId = await createOffer({ personDailyLimit: 0.1 })
    const results = await Promise.allSettled(
      Array.from({ length: 100 }, () => reserve(offerId, { cost: 0.01 })),
    )

    expect(results.filter(({ status }) => status === 'fulfilled'))
      .toHaveLength(10)
  })

  it('stops a person until the next day in UTC, and nobody else', async () => {
    const offerId = await createOffer()

    await spend(offerId, 0.048)

    await expect(reserve(offerId)).rejects.toMatchObject({
      code: 'free-access-limit',
      status: 429,
      message: 'You have used your free messages for today',
      why: 'You get new ones at 00:00 UTC, in about 12 hours.',
      fix: expect.stringContaining('Add your own key'),
      isOwnKeyOffered: true,
    })
    await expect(reserve(offerId, { userId: 2 })).resolves.toBeTypeOf('number')
    await expect(reserve(offerId, {}, TOMORROW)).resolves.toBeTypeOf('number')
  })

  it('stops everybody at the limit of the day', async () => {
    const offerId = await createOffer({ siteDailyLimit: 0.05 })

    await spend(offerId, 0.048)

    await expect(reserve(offerId, { userId: 2 })).rejects.toMatchObject({
      message: 'The free messages of this model are used up for today',
    })
    await expect(reserve(offerId, { userId: 2 }, TOMORROW))
      .resolves.toBeTypeOf('number')
  })

  it('offers no own key to a member of an organization', async () => {
    const offerId = await createOffer()

    await spend(offerId, 0.048)

    await expect(reserve(offerId, { scope: organizationKeyScope(1, 5) }))
      .rejects.toMatchObject({
        isOwnKeyOffered: false, fix: 'Choose another model.',
      })
  })

  it('says so when only running requests are in the way', async () => {
    const offerId = await createOffer()

    await reserve(offerId, { cost: 0.04 })

    await expect(reserve(offerId))
      .rejects.toMatchObject({ code: 'free-access-busy' })
  })

  it('keeps an offer for short messages when a long one does not fit',
    async () => {
      const offerId = await createOffer({ totalLimit: 0.05 })

      await spend(offerId, 0.03)

      await expect(reserve(offerId, { userId: 2, cost: 0.04 }))
        .rejects.toMatchObject({ code: 'free-access-too-long' })
      await expect(reserve(offerId, { userId: 2 }))
        .resolves.toBeTypeOf('number')
    })

  it('stops the offer at its total and tells the owner once', async () => {
    const offerId = await createOffer({ totalLimit: 0.05 })

    await spend(offerId, 0.02)
    await spend(offerId, 0.028, { userId: 2 })
    mocks.sendEmail.mockClear()

    for (const userId of [3, 4]) {
      await expect(reserve(offerId, { userId })).rejects.toMatchObject({
        message: 'This model is no longer free',
      })
    }

    expect((await db().select().from(schema.siteOffers))[0]!.isOpen).toBe(false)
    expect(await db().select().from(schema.featureAuditLog)).toEqual([
      expect.objectContaining({
        actorKind: 'system',
        actorUserId: null,
        action: 'site-offer.set',
        before: expect.objectContaining({ isOpen: true }),
        after: expect.objectContaining({
          change: 'stopped', reason: 'total-limit', id: offerId, isOpen: false,
        }),
      }),
    ])
    expect(sentSubjects()).toEqual([
      'Free access on Anthropic has stopped: the total is spent',
    ])
    expect(kvPut).toHaveBeenCalled()
  })

  it('writes to the owner once at 80% of the day and of the total',
    async () => {
      const offerId = await createOffer({
        personDailyLimit: 1, siteDailyLimit: 0.1, totalLimit: 0.2,
      })

      await spend(offerId, 0.07)
      expect(sentSubjects()).toEqual([])

      await spend(offerId, 0.01)
      await spend(offerId, 0.01)
      expect(sentSubjects())
        .toEqual(['Free access on Anthropic: 80% of today is spent'])

      await spend(offerId, 0.072, { now: TOMORROW })
      expect(sentSubjects()).toEqual([
        'Free access on Anthropic: 80% of today is spent',
        'Free access on Anthropic: 80% of the total is spent',
      ])
      expect(mocks.sendEmail.mock.calls[1]![0]).toMatchObject({
        to: 'owner@example.com',
        html: expect.stringContaining('$0.16 of $0.20'),
      })
    })

  it('tries the email again after one that did not go out', async () => {
    const offerId = await createOffer({ personDailyLimit: 1, totalLimit: 5 })

    mocks.sendEmail.mockRejectedValueOnce(new Error('down'))
    await spend(offerId, 0.085)
    await spend(offerId, 0.001)

    expect(mocks.sendEmail).toHaveBeenCalledTimes(2)
  })

  it('books what nobody ended after an hour, for its own day', async () => {
    const offerId = await createOffer()

    await reserve(offerId, { cost: 0.03 })
    await reserve(offerId, { cost: 0.01 })
    await reserve(offerId, { userId: 2, cost: 0.02 })

    expect(await bookExpiredReservations(
      db(),
      new Date(NOW.getTime() + HOUR_IN_MS / 2),
    )).toBe(0)
    expect(await bookExpiredReservations(
      db(),
      new Date(TOMORROW.getTime() + HOUR_IN_MS),
    )).toBe(3)

    expect(await readReservations()).toEqual([])
    expect(await readSpending(offerId))
      .toEqual({ '2027-01-10': 0.06, 'total': 0.06 })
    expect(await db().select().from(schema.keyUsageDaily)).toEqual([
      expect.objectContaining({ userId: 1, requests: 2, estimatedRequests: 2 }),
      expect.objectContaining({ userId: 2, requests: 1, estimatedRequests: 1 }),
    ])
  })

  it('stops a whole network, however many accounts it has', async () => {
    const offerId = await createOffer({
      networkDailyLimit: 0.05, siteDailyLimit: 1, totalLimit: 1,
    })
    const cafe = { network: 'cafe' }

    await spend(offerId, 0.024, { ...cafe, userId: 1 })
    await spend(offerId, 0.024, { ...cafe, userId: 2 })

    await expect(reserve(offerId, { ...cafe, userId: 3 }))
      .rejects.toMatchObject({
        code: 'free-access-limit',
        status: 429,
        message: 'The free messages of your network are used up for today',
        why: expect.stringContaining('00:00 UTC, in about 12 hours'),
      })
    await expect(reserve(offerId, { userId: 3 })).resolves.toBeTypeOf('number')
    await expect(reserve(offerId, { ...cafe, userId: 3 }, TOMORROW))
      .resolves.toBeTypeOf('number')
  })

  it('never lets accounts of a network past its limit together', async () => {
    const offerId = await createOffer({
      networkDailyLimit: 0.1, siteDailyLimit: 9, totalLimit: 9,
    })
    const results = await Promise.allSettled(
      Array.from({ length: 50 }, (_item, index) => {
        return reserve(offerId, {
          userId: index + 1, network: 'cafe', cost: 0.01,
        })
      }),
    )

    expect(results.filter(({ status }) => status === 'fulfilled'))
      .toHaveLength(10)
  })

  it('gives no new limit to an account that was deleted and made again',
    async () => {
      const offerId = await createOffer()
      const person = { mailbox: 'same', network: 'home' }

      await spend(offerId, 0.03, { ...person, userId: 1 })

      const running = await reserve(offerId, { ...person, cost: 0.018 })

      await anonymizeKeyUsage(db(), 1)
      await expect(reserve(offerId, { ...person, userId: 2 }))
        .rejects.toMatchObject({ code: 'free-access-busy' })

      await settleReservation(db(), { id: running, offerId }, {
        cost: 0.018, inputTokens: 1, outputTokens: 1, isEstimated: false,
      }, NOW)
      await expect(reserve(offerId, {
        ...person, network: 'other', userId: 2,
      })).rejects.toMatchObject({
        message: 'You have used your free messages for today',
      })
      await expect(reserve(offerId, { userId: 2 }))
        .resolves.toBeTypeOf('number')
    })

  it('keeps no mark longer than its day', async () => {
    const offerId = await createOffer()

    await spend(offerId, 0.01)

    const late = await reserve(offerId)

    expect(await db().select().from(schema.siteUsageMarks)).toEqual([
      expect.objectContaining({
        kind: 'network', mark: '2027-01-10 network of 1', cost: 0.01,
      }),
      expect.objectContaining({
        kind: 'mailbox', mark: '2027-01-10 mailbox of 1', cost: 0.01,
      }),
    ])

    await deleteOldUsageMarks(db(), NOW)
    expect(await db().select().from(schema.siteUsageMarks)).toHaveLength(2)

    await deleteOldUsageMarks(db(), TOMORROW)
    await settleReservation(db(), { id: late, offerId }, {
      cost: 0.02, inputTokens: 1, outputTokens: 1, isEstimated: false,
    }, TOMORROW)

    expect(await db().select().from(schema.siteUsageMarks)).toEqual([])
    expect(await readReservations()).toEqual([])
    expect(await readSpending(offerId))
      .toEqual({ '2027-01-10': 0.03, 'total': 0.03 })
  })

  it('pays for nothing without a way to know the network', async () => {
    const offerId = await createOffer()

    await expect(reserveSpending(db(), {
      scope: personalKeyScope(1),
      offerId,
      feature: 'chat',
      provider: 'anthropic',
      model: 'claude-haiku-5-5',
      cost: 0.02,
      minimumCost: 0.005,
    }, NOW)).rejects.toMatchObject({ status: 503 })
    expect(await readReservations()).toEqual([])
  })

  it('pays for nothing without all four limits or when closed', async () => {
    for (const values of [
      { personDailyLimit: null },
      { networkDailyLimit: null },
      { siteDailyLimit: null },
      { totalLimit: null },
      { isOpen: false },
    ]) {
      await expect(reserve(await createOffer(values)))
        .rejects.toMatchObject({ code: 'free-access-limit' })
    }

    expect(await readReservations()).toEqual([])
  })

  it('keeps the totals without a person who deleted the account', async () => {
    const offerId = await createOffer()

    await spend(offerId, 0.01)

    const id = await reserve(offerId)

    await anonymizeKeyUsage(db(), 1)
    await settleReservation(db(), { id, offerId }, {
      cost: 0.02, inputTokens: 1, outputTokens: 1, isEstimated: false,
    }, NOW)

    expect(await readSpending(offerId))
      .toEqual({ '2027-01-10': 0.03, 'total': 0.03 })
    expect(await db().select().from(schema.keyUsageDaily)).toEqual([
      expect.objectContaining({ userId: 0, requests: 2 }),
    ])
  })

  it('leaves no spending of an offer that was deleted meanwhile', async () => {
    const offerId = await createOffer()
    const id = await reserve(offerId)

    await db().delete(schema.siteOffers)
    await settleReservation(db(), { id, offerId }, {
      cost: 0.02, inputTokens: 1, outputTokens: 1, isEstimated: false,
    }, NOW)

    expect(await readSpending(offerId)).toEqual({})
    expect(await readReservations()).toEqual([])
  })

  it('stops every open offer of a provider at a billing problem', async () => {
    const first = await createOffer()
    const second = await createOffer()
    const other = await createOffer({ provider: 'openai' })

    await createOffer({ isOpen: false })
    await stopSiteOffers(db(), { provider: 'anthropic', reason: 'billing' })
    await stopSiteOffers(db(), { provider: 'anthropic', reason: 'billing' })

    const open = (await db().select().from(schema.siteOffers))
      .filter(({ isOpen }) => isOpen)

    expect(open.map(({ id }) => id)).toEqual([other])
    expect((await db().select().from(schema.featureAuditLog))
      .map(({ after }) => (after as { id: number }).id))
      .toEqual([first, second])
    expect(sentSubjects())
      .toEqual(['Free access on Anthropic has stopped: a billing problem'])
  })

  describe('what the page shows', () => {
    function readStates(
      offerId: number,
      { userId = 1, lowestCost = 0.005, now = NOW }: {
        userId?: number
        lowestCost?: number
        now?: Date
      } = {},
    ) {
      return readOfferedModelStates(db(), {
        userId,
        readSiteMarks: async day => ({
          network: `${day} network of ${userId}`,
          mailbox: `${day} mailbox of ${userId}`,
        }),
      }, ['claude-haiku-5-5', 'claude-sonnet-5-6'].map((model) => {
        return { offerId, model, lowestCost }
      }), now)
    }

    it('is free until the limit of the person, and again tomorrow', async () => {
      const offerId = await createOffer({ siteDailyLimit: 1, totalLimit: 1 })

      expect(await readStates(offerId)).toEqual(['open', 'open'])

      await spend(offerId, 0.05)

      expect(await readStates(offerId)).toEqual(['used-up', 'used-up'])
      expect(await readStates(offerId, { userId: 2 }))
        .toEqual(['open', 'open'])
      expect(await readStates(offerId, { now: TOMORROW }))
        .toEqual(['open', 'open'])
    })

    it('remembers a refusal that the page cannot foresee', async () => {
      const offerId = await createOffer({ siteDailyLimit: 1, totalLimit: 1 })

      await spend(offerId, 0.04)
      expect(await readStates(offerId)).toEqual(['open', 'open'])

      await expect(reserve(offerId, { minimumCost: 0.02 })).rejects
        .toMatchObject({ status: 429 })

      expect(await readStates(offerId)).toEqual(['used-up', 'open'])
      expect(await readStates(offerId, { userId: 2 }))
        .toEqual(['open', 'open'])
      expect(await readStates(offerId, { now: TOMORROW }))
        .toEqual(['open', 'open'])

      await db().update(schema.siteOffers).set({ personDailyLimit: 0.5 })
      expect(await readStates(offerId)).toEqual(['open', 'open'])
    })

    it('does not count what a running request holds', async () => {
      const offerId = await createOffer()

      await reserve(offerId, { cost: 0.05 })

      expect(await readStates(offerId)).toEqual(['open', 'open'])
    })

    it('is over with the offer and with its total limit', async () => {
      const offerId = await createOffer({
        personDailyLimit: 1, siteDailyLimit: 1, totalLimit: 0.1,
      })

      await spend(offerId, 0.1, { userId: 2 })
      expect(await readStates(offerId)).toEqual(['ended', 'ended'])

      const closedId = await createOffer({ isOpen: false })

      expect(await readStates(closedId)).toEqual(['ended', 'ended'])
      expect(await readStates(closedId + 1)).toEqual(['ended', 'ended'])
    })
  })
})
