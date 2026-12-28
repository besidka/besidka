import type {
  TelemetryAdminData,
  TelemetryDeliveryError,
  TelemetryErrorData,
  TelemetryEventKind,
  TelemetryHeader,
  TelemetryUsageData,
} from '#shared/utils/organization-telemetry'
import type { OtlpAttributes, OtlpLogRecord } from '~~/server/utils/organizations/telemetry/otlp'
import { and, asc, eq, gte, isNull, lte, or, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/sqlite-core'
import {
  TELEMETRY_EVENT_TTL_HOURS,
  isTelemetryAdminAction,
  parseTelemetryHeaders,
} from '#shared/utils/organization-telemetry'
import * as schema from '~~/server/db/schema'
import { safeFetch } from '~~/server/utils/net/safe-fetch'
import {
  encodeOtlpLogs,
  hasRefusedRecords,
} from '~~/server/utils/organizations/telemetry/otlp'

/**
 * Sends the telemetry of organizations to their own services (BES-849). It is
 * the only code that reads the key and the only one that contacts a service.
 * A scheduled job calls it every minute, so a slow or dead service never
 * delays a person. Each delivery is of one organization: the claim, the
 * events, the key and the address all come from the same id.
 */

type DbClient = ReturnType<typeof useDb>

const { organizationTelemetry, organizationTelemetryEvents, users } = schema

const PROTOBUF_TYPE = 'application/x-protobuf'
const SCOPE = { name: 'besidka.organization', version: '1' }
const EVENTS_PER_REQUEST = 200
const REQUESTS_PER_RUN = 10
const PARALLEL_ORGANIZATIONS = 3
const MAX_ORGANIZATIONS_PER_RUN = 100
const MAX_RUNTIME_MS = 40 * 1000
/** Longer than a run can last, so a run that died does not block for long. */
const LEASE_SECONDS = 120
const MAX_WAIT_SECONDS = 60 * 60

interface TelemetryTarget {
  endpoint: string
  headers: TelemetryHeader[]
}

interface TelemetryClaim {
  id: number
  organizationId: number
  endpoint: string
  headersEncrypted: string
  failures: number
}

/** Only for the key that was used: the state of a new one is its own. */
function isClaimed(claim: TelemetryClaim) {
  return and(
    eq(organizationTelemetry.id, claim.id),
    eq(organizationTelemetry.headersEncrypted, claim.headersEncrypted),
  )
}

interface DeliveryResult {
  error: TelemetryDeliveryError | null
  /** What the service asked for with `Retry-After`. */
  retryAfterSeconds: number
}

const FETCH_ERRORS: Readonly<Record<string, TelemetryDeliveryError>> = {
  'safe-fetch-timeout': 'timeout',
  'safe-fetch-redirect-refused': 'redirected',
  'safe-fetch-network': 'unreachable',
  'safe-fetch-too-large': 'service-error',
}

function toDeliveryError(status: number): TelemetryDeliveryError {
  if (status === 401 || status === 403) {
    return 'key-rejected'
  }

  if (status === 404 || status === 405 || status === 410) {
    return 'not-found'
  }

  if (status === 400 || status === 415 || status === 422) {
    return 'format-refused'
  }

  if (status === 402 || status === 429) {
    return 'rate-limited'
  }

  if (status >= 300 && status < 400) {
    return 'redirected'
  }

  return status >= 500 ? 'service-error' : 'other'
}

function readRetryAfter(response: Response, now: number): number {
  const value = response.headers.get('retry-after')

  if (!value) {
    return 0
  }

  const seconds = /^\d+$/.test(value)
    ? Number(value)
    : (Date.parse(value) - now) / 1000

  return Number.isFinite(seconds)
    ? Math.min(Math.max(0, Math.ceil(seconds)), MAX_WAIT_SECONDS)
    : 0
}

/**
 * The service has the records once it answers with a success. A body that is
 * too long or never ends changes nothing about that, and a failure here would
 * send the same records again.
 */
async function readRefusal(
  response: Response,
): Promise<TelemetryDeliveryError | null> {
  try {
    const body = new Uint8Array(await response.arrayBuffer())

    return hasRefusedRecords(body, response.headers.get('content-type'))
      ? 'records-refused'
      : null
  } catch {
    return null
  }
}

/** One request. It never throws and never keeps what the service wrote. */
async function deliver(
  target: TelemetryTarget,
  organization: { name: string, slug: string },
  records: readonly OtlpLogRecord[],
): Promise<DeliveryResult> {
  try {
    const response = await safeFetch(target.endpoint, {
      purpose: 'telemetry',
      method: 'POST',
      headers: [
        ...target.headers.map(({ name, value }): [string, string] => {
          return [name, value]
        }),
        ['content-type', PROTOBUF_TYPE],
        ['accept', PROTOBUF_TYPE],
      ],
      body: encodeOtlpLogs({
        resource: {
          'service.name': 'besidka',
          'besidka.organization.name': organization.name,
          'besidka.organization.slug': organization.slug,
        },
        scope: SCOPE,
        records,
      }),
    })

    if (!response.ok) {
      await response.body?.cancel()

      return {
        error: toDeliveryError(response.status),
        retryAfterSeconds: readRetryAfter(response, Date.now()),
      }
    }

    return {
      error: await readRefusal(response),
      retryAfterSeconds: 0,
    }
  } catch (exception) {
    const { code } = exception as { code?: unknown }

    return {
      error: typeof code === 'string'
        ? FETCH_ERRORS[code] ?? 'address-refused'
        : 'unreachable',
      retryAfterSeconds: 0,
    }
  }
}

/** Sends one test record, before an address is saved and for the button. */
export async function checkTelemetryTarget(
  target: TelemetryTarget,
  organization: { name: string, slug: string },
): Promise<TelemetryDeliveryError | null> {
  const { error } = await deliver(target, organization, [{
    time: new Date(),
    name: 'besidka.check',
    body: 'Besidka can send telemetry here',
    severity: 'INFO',
    attributes: { 'besidka.event.id': crypto.randomUUID() },
  }])

  return error
}

interface TelemetryPerson {
  id: number | null
  email: string | null
}

interface TelemetryEvent {
  eventId: string
  createdAt: Date
  kind: TelemetryEventKind
  data: TelemetryUsageData | TelemetryErrorData | TelemetryAdminData
  user: TelemetryPerson
  member: TelemetryPerson
}

function describeRequest(
  data: TelemetryUsageData | TelemetryErrorData,
): OtlpAttributes {
  return {
    'besidka.feature': data.feature,
    'gen_ai.provider.name': data.provider,
    'gen_ai.request.model': data.model,
  }
}

function describeEvent(
  { data, kind, member }: TelemetryEvent,
): Pick<OtlpLogRecord, 'body' | 'severity' | 'attributes'> | null {
  if (kind === 'usage') {
    const usage = data as TelemetryUsageData

    return {
      body: 'Request to a model or service',
      severity: 'INFO',
      attributes: {
        ...describeRequest(usage),
        'gen_ai.usage.input_tokens': usage.inputTokens,
        'gen_ai.usage.output_tokens': usage.outputTokens,
        'besidka.requests': usage.requests,
        'besidka.cost.usd': usage.cost === null
          ? null
          : { double: usage.cost },
        'besidka.cost.estimated': usage.isEstimated,
      },
    }
  }

  if (kind === 'error') {
    const failure = data as TelemetryErrorData

    return {
      body: 'Request to a model or service failed',
      severity: 'ERROR',
      attributes: {
        ...describeRequest(failure),
        'error.type': failure.error,
        'http.response.status_code': failure.status,
      },
    }
  }

  const change = data as TelemetryAdminData

  if (!isTelemetryAdminAction(change.action)) {
    return null
  }

  return {
    body: 'Change in the organization',
    severity: 'INFO',
    attributes: {
      'besidka.action': change.action,
      'besidka.change.feature': change.feature,
      'besidka.change.provider': change.provider,
      'besidka.change.host': change.host,
      'besidka.change.domain': change.domain,
      'besidka.change.role': change.role,
      'besidka.change.amount.usd': change.amount === undefined
        ? null
        : { double: change.amount },
      'besidka.change.models': change.models,
      'besidka.change.member.id': member.id === null
        ? null
        : String(member.id),
      'besidka.change.member.email': member.email,
    },
  }
}

/** The one place that decides which fields go out. */
export function toTelemetryRecord(event: TelemetryEvent): OtlpLogRecord | null {
  const described = describeEvent(event)

  return described && {
    ...described,
    time: event.createdAt,
    name: `besidka.${event.kind}`,
    attributes: {
      'besidka.event.id': event.eventId,
      'user.id': event.user.id === null ? null : String(event.user.id),
      'user.email': event.user.email,
      ...described.attributes,
    },
  }
}

/**
 * The oldest events of one organization, or none once its address or key is
 * another one. The addresses of the people are read now and not kept in the
 * queue, so an account that is gone is not sent.
 */
async function readWaitingEvents(
  db: DbClient,
  claim: TelemetryClaim,
  now: Date,
) {
  const members = alias(users, 'members')

  return await db
    .select({
      id: organizationTelemetryEvents.id,
      eventId: organizationTelemetryEvents.eventId,
      createdAt: organizationTelemetryEvents.createdAt,
      kind: organizationTelemetryEvents.kind,
      data: organizationTelemetryEvents.data,
      userId: users.id,
      userEmail: users.email,
      memberUserId: members.id,
      memberEmail: members.email,
    })
    .from(organizationTelemetryEvents)
    .innerJoin(organizationTelemetry, and(
      eq(
        organizationTelemetry.organizationId,
        organizationTelemetryEvents.organizationId,
      ),
      isClaimed(claim),
    ))
    .leftJoin(users, eq(users.id, organizationTelemetryEvents.userId))
    .leftJoin(
      members,
      eq(members.id, organizationTelemetryEvents.memberUserId),
    )
    .where(and(
      eq(organizationTelemetryEvents.organizationId, claim.organizationId),
      gte(organizationTelemetryEvents.createdAt, new Date(
        now.getTime() - TELEMETRY_EVENT_TTL_HOURS * 60 * 60 * 1000,
      )),
    ))
    .orderBy(asc(organizationTelemetryEvents.id))
    .limit(EVENTS_PER_REQUEST)
}

async function listDueOrganizations(
  db: DbClient,
  now: Date,
): Promise<number[]> {
  const rows = await db
    .select({ organizationId: organizationTelemetry.organizationId })
    .from(organizationTelemetry)
    .where(and(
      lte(organizationTelemetry.nextAttemptAt, now),
      sql`exists (
        select 1 from organization_telemetry_events e
        where e.organization_id = ${organizationTelemetry.organizationId}
      )`,
    ))
    .orderBy(asc(organizationTelemetry.nextAttemptAt))
    .limit(MAX_ORGANIZATIONS_PER_RUN)

  return rows.map(({ organizationId }) => organizationId)
}

/** One run at a time has an organization. A suspended one sends nothing. */
async function claimOrganization(
  db: DbClient,
  organizationId: number,
  now: Date,
): Promise<TelemetryClaim | null> {
  const { leaseUntil, nextAttemptAt } = organizationTelemetry
  const [claim] = await db
    .update(organizationTelemetry)
    .set({
      leaseUntil: new Date(now.getTime() + LEASE_SECONDS * 1000),
      updatedAt: sql`${organizationTelemetry.updatedAt}`,
    })
    .where(and(
      eq(organizationTelemetry.organizationId, organizationId),
      lte(nextAttemptAt, now),
      or(isNull(leaseUntil), lte(leaseUntil, now)),
      sql`exists (
        select 1 from organizations o
        where o.id = ${organizationId} and o.suspended_at is null
      )`,
    ))
    .returning({
      id: organizationTelemetry.id,
      organizationId: organizationTelemetry.organizationId,
      endpoint: organizationTelemetry.endpoint,
      headersEncrypted: organizationTelemetry.headersEncrypted,
      failures: organizationTelemetry.failures,
    })

  return claim ?? null
}

/** 1, 2, 4 minutes and so on, up to an hour. */
export function getTelemetryWaitSeconds(
  failures: number,
  retryAfterSeconds: number,
): number {
  return Math.min(
    MAX_WAIT_SECONDS,
    Math.max(60 * 2 ** Math.min(failures - 1, 10), retryAfterSeconds),
  )
}

/** Without a result nothing was sent, so the last status stays. */
async function settle(
  db: DbClient,
  claim: TelemetryClaim,
  result: DeliveryResult | null,
  hasDelivered: boolean,
): Promise<void> {
  const unchanged = { updatedAt: sql`${organizationTelemetry.updatedAt}` }

  if (!result) {
    await db
      .update(organizationTelemetry)
      .set({ ...unchanged, leaseUntil: null })
      .where(isClaimed(claim))

    return
  }

  const now = new Date()
  const failures = hasDelivered ? 1 : claim.failures + 1

  await db
    .update(organizationTelemetry)
    .set({
      ...unchanged,
      leaseUntil: null,
      ...hasDelivered ? { lastDeliveredAt: now } : {},
      ...result.error
        ? {
          failures,
          lastError: result.error,
          lastErrorAt: now,
          nextAttemptAt: new Date(now.getTime() + 1000
          * getTelemetryWaitSeconds(failures, result.retryAfterSeconds)),
        }
        : {
          failures: 0,
          lastError: null,
          lastErrorAt: null,
          nextAttemptAt: now,
        },
    })
    .where(isClaimed(claim))
}

export interface TelemetryDelivery {
  organizationId: number
  events: number
  error: TelemetryDeliveryError | null
}

async function sendOrganizationTelemetry(
  db: DbClient,
  organizationId: number,
  deadline: number,
): Promise<TelemetryDelivery | null> {
  const claim = await claimOrganization(db, organizationId, new Date())

  if (!claim) {
    return null
  }

  const [organization] = await db
    .select({
      name: schema.organizations.name,
      slug: schema.organizations.slug,
    })
    .from(schema.organizations)
    .where(eq(schema.organizations.id, claim.organizationId))
    .limit(1)
  const headers = parseTelemetryHeaders(
    await useDecryptText(claim.headersEncrypted),
  )
  const target = { endpoint: claim.endpoint, headers: headers ?? [] }
  let result: DeliveryResult | null = null
  let events = 0

  for (let request = 0; request < REQUESTS_PER_RUN; request += 1) {
    const waiting = organization && Date.now() < deadline
      ? await readWaitingEvents(db, claim, new Date())
      : []

    if (!organization || !waiting.length) {
      break
    }

    const records = waiting
      .map((row) => {
        return toTelemetryRecord({
          ...row,
          user: { id: row.userId, email: row.userEmail },
          member: { id: row.memberUserId, email: row.memberEmail },
        })
      })
      .filter(record => record !== null)

    result = await deliver(target, organization, records)

    if (result.error && result.error !== 'records-refused') {
      break
    }

    events += waiting.length
    await db.delete(organizationTelemetryEvents).where(and(
      eq(organizationTelemetryEvents.organizationId, claim.organizationId),
      lte(organizationTelemetryEvents.id, waiting.at(-1)!.id),
    ))

    if (result.error || waiting.length < EVENTS_PER_REQUEST) {
      break
    }
  }

  await settle(db, claim, result, events > 0)

  return { organizationId, events, error: result?.error ?? null }
}

/**
 * Sends what waits for every organization that is due. One whose service
 * fails or whose data is broken never stops the others.
 */
export async function sendDueTelemetry(
  db: DbClient,
  now: Date = new Date(),
): Promise<{ deliveries: TelemetryDelivery[], failures: unknown[] }> {
  const deadline = Date.now() + MAX_RUNTIME_MS
  const due = await listDueOrganizations(db, now)
  const deliveries: TelemetryDelivery[] = []
  const failures: unknown[] = []

  async function work(): Promise<void> {
    for (
      let organizationId = due.shift();
      organizationId !== undefined && Date.now() < deadline;
      organizationId = due.shift()
    ) {
      try {
        const delivery = await sendOrganizationTelemetry(
          db,
          organizationId,
          deadline,
        )

        if (delivery) {
          deliveries.push(delivery)
        }
      } catch (exception) {
        failures.push(exception)
      }
    }
  }

  await Promise.all(Array.from({ length: PARALLEL_ORGANIZATIONS }, work))

  return { deliveries, failures }
}

/** For the button of an owner or admin. Null when no address is saved. */
export async function checkOrganizationTelemetry(
  db: DbClient,
  organization: { id: number, name: string, slug: string },
): Promise<{ error: TelemetryDeliveryError | null } | null> {
  const [saved] = await db
    .select({
      id: organizationTelemetry.id,
      organizationId: organizationTelemetry.organizationId,
      endpoint: organizationTelemetry.endpoint,
      headersEncrypted: organizationTelemetry.headersEncrypted,
      failures: organizationTelemetry.failures,
    })
    .from(organizationTelemetry)
    .where(eq(organizationTelemetry.organizationId, organization.id))
    .limit(1)

  if (!saved) {
    return null
  }

  const error = await checkTelemetryTarget({
    endpoint: saved.endpoint,
    headers: parseTelemetryHeaders(
      await useDecryptText(saved.headersEncrypted),
    ) ?? [],
  }, organization)
  const now = new Date()

  await db
    .update(organizationTelemetry)
    .set({
      updatedAt: sql`${organizationTelemetry.updatedAt}`,
      ...error
        ? { lastError: error, lastErrorAt: now }
        : {
          failures: 0,
          lastDeliveredAt: now,
          lastError: null,
          lastErrorAt: null,
          nextAttemptAt: now,
        },
    })
    .where(isClaimed(saved))

  return { error }
}
