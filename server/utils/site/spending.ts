import type { SQL } from 'drizzle-orm'
import type { SiteUsageMarkKind } from '#shared/utils/free-access-limits'
import type { KeyUsageFeature } from '#shared/utils/key-usage'
import type { KeyScope } from '~~/server/utils/keys/resolver'
import type {
  ReadSiteMarks,
  SiteUsageMarks,
} from '~~/server/utils/site/usage-marks'
import {
  and, eq, gte, inArray, isNotNull, isNull, lt, sql,
} from 'drizzle-orm'
import { log } from 'evlog'
import { LIMIT_ALERT_SHARE } from '#shared/utils/free-access-limits'
import { toUsageDay } from '#shared/utils/key-usage'
import * as schema from '~~/server/db/schema'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'
import { buildKeyUsageUpsert } from '~~/server/utils/keys/usage'
import {
  createFreeAccessBusyError,
  createFreeAccessEndedError,
  createFreeAccessTooLongError,
  createFreeAccessUnknownError,
  createNetworkLimitError,
  createPersonLimitError,
  createSiteDayLimitError,
} from '~~/server/utils/site/limit-errors'
import {
  restartLimitAlerts,
  TOTAL_PERIOD,
} from '~~/server/utils/site/offer-spending'
import { stopSiteOffers } from '~~/server/utils/site/offer-stop'
import { sendLimitAlert } from '~~/server/utils/site/owner-emails'
import { createRefusalMarks } from '~~/server/utils/site/usage-marks'

/**
 * The spending limits of free offers (BES-802). A request first reserves the
 * most that it can cost, and the check is a part of the same INSERT, so
 * requests that run at the same time cannot pass a limit together. When the
 * request ends, its real cost takes the place of the reservation. See
 * "Spending limits" in `docs/site-keys-and-default-models.md`.
 */

type DbClient = ReturnType<typeof useDb>

const MILLISECONDS_PER_SECOND = 1000

/** Longer than any answer. After it the hourly job books the reservation. */
const RESERVATION_SECONDS = 60 * 60

/** Sums of small numbers are never exact. */
const ROUNDING = 1e-9

const {
  siteOffers, siteOfferSpending, siteUsageMarks, siteUsageReservations,
} = schema

export interface ReservationInput {
  scope: KeyScope
  offerId: number
  feature: KeyUsageFeature
  provider: string
  model: string
  /** The most that the request can cost, in USD. */
  cost: number
  /** The same for the shortest request to this model. */
  minimumCost: number
}

export interface RequestCost {
  cost: number
  inputTokens: number
  outputTokens: number
  /** The provider did not report everything that it bills. */
  isEstimated: boolean
}

interface Limit {
  limit: number | null
  spent: number
  /** What the requests that still run may cost at most. */
  reserved: number
}

export interface OfferSpending {
  isOpen: boolean
  person: Limit
  /** The same limit for all accounts with one mailbox (BES-803). */
  mailbox: Limit
  network: Limit
  day: Limit
  total: Limit
}

function toSeconds(date: Date): number {
  return Math.floor(date.getTime() / MILLISECONDS_PER_SECOND)
}

function selectSpent(offerId: number, period: string): SQL<number> {
  return sql<number>`coalesce((
    select cost from site_offer_spending
    where offer_id = ${offerId} and period = ${period}
  ), 0)`.mapWith(Number)
}

function selectPersonSpent(
  offerId: number,
  userId: number,
  day: string,
): SQL<number> {
  return sql<number>`(
    select coalesce(sum(cost), 0) from key_usage_daily
    where payer_type = 'offer' and payer_id = ${offerId}
      and user_id = ${userId} and day = ${day}
  )`.mapWith(Number)
}

function selectMarkSpent(
  offerId: number,
  day: string,
  kind: SiteUsageMarkKind,
  mark: string,
): SQL<number> {
  return sql<number>`coalesce((
    select cost from site_usage_marks
    where offer_id = ${offerId} and day = ${day}
      and kind = ${kind} and mark = ${mark}
  ), 0)`.mapWith(Number)
}

function selectReserved(offerId: number, filter: SQL = sql`1`): SQL<number> {
  return sql<number>`(
    select coalesce(sum(cost), 0) from site_usage_reservations
    where offer_id = ${offerId} and ${filter}
  )`.mapWith(Number)
}

interface Spender {
  userId: number
  marks: SiteUsageMarks
}

function selectLimits(
  offerId: number,
  { marks, userId }: Spender,
  day: string,
) {
  return {
    personSpent: selectPersonSpent(offerId, userId, day),
    personReserved: selectReserved(
      offerId,
      sql`user_id = ${userId} and day = ${day}`,
    ),
    mailboxSpent: selectMarkSpent(offerId, day, 'mailbox', marks.mailbox),
    mailboxReserved: selectReserved(
      offerId,
      sql`mailbox_mark = ${marks.mailbox} and day = ${day}`,
    ),
    networkSpent: selectMarkSpent(offerId, day, 'network', marks.network),
    networkReserved: selectReserved(
      offerId,
      sql`network_mark = ${marks.network} and day = ${day}`,
    ),
    daySpent: selectSpent(offerId, day),
    dayReserved: selectReserved(offerId, sql`day = ${day}`),
    totalSpent: selectSpent(offerId, TOTAL_PERIOD),
    totalReserved: selectReserved(offerId),
  }
}

/** An offer without a limit is refused too: a comparison with NULL fails. */
function buildReservation(
  db: DbClient,
  input: ReservationInput,
  spender: Spender,
  day: string,
  now: Date,
) {
  const { cost, feature, model, offerId, provider } = input
  const { marks, userId } = spender
  const createdAt = toSeconds(now)
  const spending = selectLimits(offerId, spender, day)

  return db.all<{ id: number }>(sql`
    insert into site_usage_reservations (
      created_at, updated_at, offer_id, user_id, day, feature, provider,
      model, cost, expires_at, network_mark, mailbox_mark
    )
    select ${createdAt}, ${createdAt}, id, ${userId}, ${day}, ${feature},
      ${provider}, ${model}, ${cost}, ${createdAt + RESERVATION_SECONDS},
      ${marks.network}, ${marks.mailbox}
    from site_offers
    where id = ${offerId} and is_open = 1
      and ${spending.personSpent} + ${spending.personReserved} + ${cost}
        <= person_daily_limit + ${ROUNDING}
      and ${spending.mailboxSpent} + ${spending.mailboxReserved} + ${cost}
        <= person_daily_limit + ${ROUNDING}
      and ${spending.networkSpent} + ${spending.networkReserved} + ${cost}
        <= network_daily_limit + ${ROUNDING}
      and ${spending.daySpent} + ${spending.dayReserved} + ${cost}
        <= site_daily_limit + ${ROUNDING}
      and ${spending.totalSpent} + ${spending.totalReserved} + ${cost}
        <= total_limit + ${ROUNDING}
    returning id
  `)
}

function buildSpendingRead(
  db: DbClient,
  offerId: number,
  spender: Spender,
  day: string,
) {
  const spending = selectLimits(offerId, spender, day)

  return db
    .select({
      isOpen: siteOffers.isOpen,
      personDailyLimit: siteOffers.personDailyLimit,
      networkDailyLimit: siteOffers.networkDailyLimit,
      siteDailyLimit: siteOffers.siteDailyLimit,
      totalLimit: siteOffers.totalLimit,
      personSpent: spending.personSpent.as('person_spent'),
      personReserved: spending.personReserved.as('person_reserved'),
      mailboxSpent: spending.mailboxSpent.as('mailbox_spent'),
      mailboxReserved: spending.mailboxReserved.as('mailbox_reserved'),
      networkSpent: spending.networkSpent.as('network_spent'),
      networkReserved: spending.networkReserved.as('network_reserved'),
      daySpent: spending.daySpent.as('day_spent'),
      dayReserved: spending.dayReserved.as('day_reserved'),
      totalSpent: spending.totalSpent.as('total_spent'),
      totalReserved: spending.totalReserved.as('total_reserved'),
    })
    .from(siteOffers)
    .where(eq(siteOffers.id, offerId))
}

type SpendingRow = Awaited<ReturnType<typeof buildSpendingRead>>[number]

function toOfferSpending(row: SpendingRow): OfferSpending {
  return {
    isOpen: row.isOpen,
    person: {
      limit: row.personDailyLimit,
      spent: row.personSpent,
      reserved: row.personReserved,
    },
    mailbox: {
      limit: row.personDailyLimit,
      spent: row.mailboxSpent,
      reserved: row.mailboxReserved,
    },
    network: {
      limit: row.networkDailyLimit,
      spent: row.networkSpent,
      reserved: row.networkReserved,
    },
    day: {
      limit: row.siteDailyLimit,
      spent: row.daySpent,
      reserved: row.dayReserved,
    },
    total: {
      limit: row.totalLimit,
      spent: row.totalSpent,
      reserved: row.totalReserved,
    },
  }
}

export type Refusal
  = 'ended'
    | 'total'
    | 'day'
    | 'person'
    | 'mailbox'
    | 'network'
    | 'too-long'
    | 'busy'

/** Not even a request that costs `minimumCost` fits into the rest. */
function isUsedUp(
  { limit, spent }: Pick<Limit, 'limit' | 'spent'>,
  minimumCost: number,
): boolean {
  return minimumCost > (limit ?? 0) - spent + ROUNDING && spent > 0
}

function findRefusal(
  { limit, reserved, spent }: Limit,
  { cost, minimumCost }: Pick<ReservationInput, 'cost' | 'minimumCost'>,
): 'used-up' | 'too-long' | 'busy' | null {
  const available = (limit ?? 0) - spent + ROUNDING

  if (cost + reserved <= available) {
    return null
  }

  if (isUsedUp({ limit, spent }, minimumCost)) {
    return 'used-up'
  }

  return cost > available ? 'too-long' : 'busy'
}

/**
 * Why a reservation was refused. A limit is used up when not even the shortest
 * message fits into the rest of it: a long chat must not end an offer that
 * still answers short ones.
 */
export function explainRefusal(
  spending: OfferSpending | undefined,
  request: Pick<ReservationInput, 'cost' | 'minimumCost'>,
): Refusal {
  if (!spending?.isOpen) {
    return 'ended'
  }

  const names = ['total', 'day', 'person', 'mailbox', 'network'] as const

  if (names.some(name => spending[name].limit === null)) {
    return 'ended'
  }

  const refusals = names.map((name) => {
    return { name, refusal: findRefusal(spending[name], request) }
  })
  const usedUp = refusals.find(({ refusal }) => refusal === 'used-up')

  if (usedUp) {
    return usedUp.name
  }

  return refusals.some(({ refusal }) => refusal === 'too-long')
    ? 'too-long'
    : 'busy'
}

async function createRefusalError(
  db: DbClient,
  refusal: Refusal,
  { offerId, scope }: ReservationInput,
) {
  switch (refusal) {
    case 'total':
      await stopSiteOffers(db, { offerId, reason: 'total-limit' })

      return createFreeAccessEndedError(scope)
    case 'ended':
      return createFreeAccessEndedError(scope)
    case 'day':
      return createSiteDayLimitError(scope)
    case 'person':
    case 'mailbox':
      return createPersonLimitError(scope)
    case 'network':
      return createNetworkLimitError(scope)
    case 'too-long':
      return createFreeAccessTooLongError(scope)
    case 'busy':
      return createFreeAccessBusyError(scope)
  }
}

/** The ones that end at 00:00 UTC. */
const DAILY_REFUSALS: readonly Refusal[] = [
  'day', 'person', 'mailbox', 'network',
]

/**
 * How long the instructions and tools of a person are is known only when a
 * request is sent, so the page cannot find out by itself that a limit is used
 * up for them. This row tells it for the rest of the day (BES-804). Without it
 * the page only shows the model as free for longer, so it never throws.
 */
async function rememberRefusal(
  db: DbClient,
  { minimumCost, model, offerId, scope }: ReservationInput,
  day: string,
): Promise<void> {
  try {
    const [mark] = await createRefusalMarks(day, scope.userId, [model])

    await db
      .insert(siteUsageMarks)
      .values({
        offerId, day, kind: 'refusal', mark: mark!, cost: minimumCost,
      })
      .onConflictDoUpdate({
        target: [
          siteUsageMarks.offerId,
          siteUsageMarks.day,
          siteUsageMarks.kind,
          siteUsageMarks.mark,
        ],
        set: { cost: sql`excluded.cost`, updatedAt: new Date() },
      })
  } catch (exception) {
    log.error({
      action: 'site-refusal-not-saved',
      attributes: { siteSpending: { offerId, ...exceptionSummary(exception) } },
    })
  }
}

export interface OfferedModel {
  offerId: number
  model: string
  /** In USD, what every request to it costs at least, or 0 if unknown. */
  lowestCost: number
}

/** `ended` also when the offer was stopped after the page read its models. */
export type OfferedModelState = 'open' | 'used-up' | 'ended'

/**
 * What a limit would say about each model for this person right now, in the
 * order of `models` (BES-804). A running request does not count: it gives back
 * most of what it holds.
 */
export async function readOfferedModelStates(
  db: DbClient,
  { readSiteMarks, userId }: {
    userId: number
    readSiteMarks: ReadSiteMarks
  },
  models: readonly OfferedModel[],
  now: Date = new Date(),
): Promise<OfferedModelState[]> {
  const day = toUsageDay(now)
  const spender: Spender = { userId, marks: await readSiteMarks(day) }
  const offerIds = [...new Set(models.map(({ offerId }) => offerId))]
  const refusalMarks = await createRefusalMarks(
    day,
    userId,
    models.map(({ model }) => model),
  )
  const [refusals, ...spendingRows] = await db.batch([
    db
      .select({
        offerId: siteUsageMarks.offerId,
        mark: siteUsageMarks.mark,
        cost: siteUsageMarks.cost,
      })
      .from(siteUsageMarks)
      .where(and(
        eq(siteUsageMarks.day, day),
        eq(siteUsageMarks.kind, 'refusal'),
        sql`${siteUsageMarks.mark} in (
          select value from json_each(${JSON.stringify(refusalMarks)})
        )`,
      )),
    ...offerIds.map(offerId => buildSpendingRead(db, offerId, spender, day)),
  ])

  return models.map(({ lowestCost, offerId }, index) => {
    const [row] = spendingRows[offerIds.indexOf(offerId)] ?? []
    const refused = refusals.find((refusal) => {
      return refusal.offerId === offerId
        && refusal.mark === refusalMarks[index]
    })
    const minimumCost = Math.max(lowestCost, refused?.cost ?? 0)

    if (!row?.isOpen) {
      return 'ended'
    }

    const { day: today, mailbox, network, person, total } = toOfferSpending(row)

    if (isUsedUp(total, minimumCost)) {
      return 'ended'
    }

    return [today, person, mailbox, network].some((limit) => {
      return isUsedUp(limit, minimumCost)
    })
      ? 'used-up'
      : 'open'
  })
}

/**
 * Holds the money for one request and answers with the id of the reservation.
 * It throws when a limit refuses it, and also when D1 does not answer or the
 * scope cannot tell the network: without the check nothing runs on a key of the
 * site.
 */
export async function reserveSpending(
  db: DbClient,
  input: ReservationInput,
  now: Date = new Date(),
): Promise<number> {
  const day = toUsageDay(now)
  const { readSiteMarks, userId } = input.scope

  if (!readSiteMarks) {
    throw createFreeAccessUnknownError()
  }

  const spender: Spender = { userId, marks: await readSiteMarks(day) }
  const [reservations, [row]] = await db.batch([
    buildReservation(db, input, spender, day, now),
    buildSpendingRead(db, input.offerId, spender, day),
  ])
  const reservationId = reservations[0]?.id

  if (reservationId !== undefined) {
    return reservationId
  }

  const refusal = explainRefusal(row && toOfferSpending(row), input)

  if (DAILY_REFUSALS.includes(refusal)) {
    await rememberRefusal(db, input, day)
  }

  throw await createRefusalError(db, refusal, input)
}

/** For a request that the provider refused: it costs nothing. */
export async function releaseReservation(
  db: DbClient,
  reservationId: number,
): Promise<void> {
  await db
    .delete(siteUsageReservations)
    .where(eq(siteUsageReservations.id, reservationId))
}

/**
 * Moves reservations into the totals, each only once: without its row a
 * reservation adds nothing. `request` is the real cost, or null to book what
 * was reserved.
 */
function buildBooking(
  db: DbClient,
  filter: SQL,
  request: RequestCost | null,
  now: Date,
) {
  const cost = request
    ? sql<number>`${request.cost}`
    : sql<number>`${siteUsageReservations.cost}`
  const isEstimated = request?.isEstimated ?? true
  const createdAt = sql<Date>`${toSeconds(now)}`
  const total = sql<number>`sum(${cost})`

  function addToPeriod(period: SQL<string>) {
    return db
      .insert(siteOfferSpending)
      .select(db
        .select({
          id: sql<number>`null`.as('id'),
          createdAt: createdAt.as('created_at'),
          updatedAt: createdAt.as('updated_at'),
          offerId: siteUsageReservations.offerId,
          period: period.as('period'),
          cost: total.as('cost'),
          alertedAt: sql<Date | null>`null`.as('alerted_at'),
        })
        .from(siteUsageReservations)
        .innerJoin(
          siteOffers,
          eq(siteOffers.id, siteUsageReservations.offerId),
        )
        .where(filter)
        .groupBy(siteUsageReservations.offerId, period))
      .onConflictDoUpdate({
        target: [siteOfferSpending.offerId, siteOfferSpending.period],
        set: {
          cost: sql`${siteOfferSpending.cost} + excluded.cost`,
          updatedAt: now,
        },
      })
  }

  /** Never for a day that has ended: nothing reads such a mark any more. */
  function addToMark(
    kind: SiteUsageMarkKind,
    mark: typeof siteUsageReservations.networkMark
      | typeof siteUsageReservations.mailboxMark,
  ) {
    return db
      .insert(siteUsageMarks)
      .select(db
        .select({
          id: sql<number>`null`.as('id'),
          createdAt: createdAt.as('created_at'),
          updatedAt: createdAt.as('updated_at'),
          offerId: siteUsageReservations.offerId,
          day: siteUsageReservations.day,
          kind: sql<SiteUsageMarkKind>`${kind}`.as('kind'),
          mark: sql<string>`${mark}`.as('mark'),
          cost: total.as('cost'),
        })
        .from(siteUsageReservations)
        .innerJoin(
          siteOffers,
          eq(siteOffers.id, siteUsageReservations.offerId),
        )
        .where(and(
          filter,
          isNotNull(mark),
          gte(siteUsageReservations.day, toUsageDay(now)),
        ))
        .groupBy(
          siteUsageReservations.offerId,
          siteUsageReservations.day,
          mark,
        ))
      .onConflictDoUpdate({
        target: [
          siteUsageMarks.offerId,
          siteUsageMarks.day,
          siteUsageMarks.kind,
          siteUsageMarks.mark,
        ],
        set: {
          cost: sql`${siteUsageMarks.cost} + excluded.cost`,
          updatedAt: now,
        },
      })
  }

  return [
    buildKeyUsageUpsert(db, db
      .select({
        id: sql<number>`null`.as('id'),
        createdAt: createdAt.as('created_at'),
        updatedAt: createdAt.as('updated_at'),
        payerType: sql<'offer'>`'offer'`.as('payer_type'),
        payerId: siteUsageReservations.offerId,
        userId: siteUsageReservations.userId,
        day: siteUsageReservations.day,
        feature: siteUsageReservations.feature,
        provider: siteUsageReservations.provider,
        model: siteUsageReservations.model,
        requests: sql<number>`count(*)`.as('requests'),
        inputTokens: sql<number>`${request?.inputTokens ?? 0}`
          .as('input_tokens'),
        outputTokens: sql<number>`${request?.outputTokens ?? 0}`
          .as('output_tokens'),
        cost: total.as('cost'),
        estimatedRequests: (isEstimated
          ? sql<number>`count(*)`
          : sql<number>`0`).as('estimated_requests'),
        unpricedRequests: sql<number>`0`.as('unpriced_requests'),
      })
      .from(siteUsageReservations)
      .where(filter)
      .groupBy(
        siteUsageReservations.offerId,
        siteUsageReservations.userId,
        siteUsageReservations.day,
        siteUsageReservations.feature,
        siteUsageReservations.provider,
        siteUsageReservations.model,
      ), now),
    addToPeriod(sql<string>`${siteUsageReservations.day}`),
    addToPeriod(sql<string>`${TOTAL_PERIOD}`),
    addToMark('network', siteUsageReservations.networkMark),
    addToMark('mailbox', siteUsageReservations.mailboxMark),
    db.delete(siteUsageReservations).where(filter),
  ] as const
}

/**
 * Marks each total that has reached 80% of its limit, once, and tells the
 * owner. An admin who changes a limit starts this again.
 */
function buildAlertClaim(db: DbClient, offerIds: number[], now: Date) {
  const limit = sql`(
    select case ${siteOfferSpending.period}
      when ${TOTAL_PERIOD} then total_limit
      else site_daily_limit
    end
    from site_offers where id = ${siteOfferSpending.offerId}
  )`

  return db
    .update(siteOfferSpending)
    .set({ alertedAt: now })
    .where(and(
      inArray(siteOfferSpending.offerId, offerIds),
      inArray(siteOfferSpending.period, [TOTAL_PERIOD, toUsageDay(now)]),
      isNull(siteOfferSpending.alertedAt),
      sql`${siteOfferSpending.cost} >= ${LIMIT_ALERT_SHARE} * ${limit}`,
    ))
    .returning({
      offerId: siteOfferSpending.offerId,
      period: siteOfferSpending.period,
      cost: siteOfferSpending.cost,
      limit: sql<number>`${limit}`.mapWith(Number)
        .as('spending_limit'),
    })
}

/**
 * Puts the real cost of a request in the place of its reservation. It never
 * throws, because the person keeps the answer: a reservation that stays is
 * booked in full by the hourly job.
 */
export async function settleReservation(
  db: DbClient,
  reservation: { id: number, offerId: number },
  request: RequestCost,
  now: Date = new Date(),
): Promise<void> {
  try {
    const results = await db.batch([
      ...buildBooking(
        db,
        eq(siteUsageReservations.id, reservation.id),
        request,
        now,
      ),
      buildAlertClaim(db, [reservation.offerId], now),
    ])

    await sendLimitAlerts(db, results[6])
  } catch (exception) {
    log.error({
      action: 'site-spending-not-settled',
      attributes: {
        siteSpending: {
          offerId: reservation.offerId,
          ...exceptionSummary(exception),
        },
      },
    })
  }
}

async function sendLimitAlerts(
  db: DbClient,
  alerts: Awaited<ReturnType<typeof buildAlertClaim>>,
): Promise<void> {
  for (const { offerId, ...alert } of alerts) {
    const isSent = await sendLimitAlert(db, offerId, {
      ...alert,
      isTotal: alert.period === TOTAL_PERIOD,
    })

    if (!isSent) {
      await restartLimitAlerts(db, offerId, alert.period)
    }
  }
}

/**
 * Books the reservations that nobody ended, for example because the Worker
 * stopped. The provider may have billed such a request, so the whole amount
 * counts as spent and is marked as an estimate.
 */
export async function bookExpiredReservations(
  db: DbClient,
  now: Date = new Date(),
): Promise<number> {
  const filter = lt(siteUsageReservations.expiresAt, now)
  const expired = await db
    .select({
      offerId: siteUsageReservations.offerId,
      count: sql<number>`count(*)`.mapWith(Number).as('count'),
    })
    .from(siteUsageReservations)
    .where(filter)
    .groupBy(siteUsageReservations.offerId)

  if (!expired.length) {
    return 0
  }

  const results = await db.batch([
    ...buildBooking(db, filter, null, now),
    buildAlertClaim(db, expired.map(({ offerId }) => offerId), now),
  ])

  await sendLimitAlerts(db, results[6])

  return expired.reduce((sum, { count }) => sum + count, 0)
}

/**
 * Deletes what the limits of a network and a mailbox needed on the days before,
 * so that a hash of an address never stays longer than its day.
 */
export async function deleteOldUsageMarks(
  db: DbClient,
  now: Date = new Date(),
): Promise<void> {
  await db
    .delete(siteUsageMarks)
    .where(lt(siteUsageMarks.day, toUsageDay(now)))
}
