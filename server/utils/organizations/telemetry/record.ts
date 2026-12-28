import type { RequestEvent } from 'nuxt/server'
import type {
  TelemetryAdminAction,
  TelemetryAdminDetails,
  TelemetryErrorData,
  TelemetryEventKind,
  TelemetryRequestError,
  TelemetryUsageData,
} from '#shared/utils/organization-telemetry'
import { eq, sql } from 'drizzle-orm'
import { log } from 'evlog'
import * as schema from '~~/server/db/schema'
import { exceptionSummary } from '~~/server/utils/evlog-attributes'

/**
 * Puts what happened in an organization into its queue (BES-849). Every
 * statement names one organization and adds nothing unless that organization
 * has an address, so nobody has to ask first. Nothing here contacts a service:
 * `send.ts` does, from a scheduled job.
 */

type DbClient = ReturnType<typeof useDb>

const { organizationTelemetry, organizationTelemetryEvents } = schema

const MAX_TEXT_LENGTH = 200

interface TelemetryEventInput {
  organizationId: number
  userId: number | null
  /** The person that an admin changed something for. */
  memberUserId?: number | null
}

/** A statement, so it can share the batch of what it reports. */
function buildTelemetryEvent(
  db: DbClient,
  { memberUserId, organizationId, userId }: TelemetryEventInput,
  kind: TelemetryEventKind,
  data: object,
) {
  return db.insert(organizationTelemetryEvents).select(db
    .select({
      id: sql<number>`null`.as('id'),
      createdAt: sql<Date>`${Date.now()}`.as('created_at'),
      eventId: sql<string>`${crypto.randomUUID()}`.as('event_id'),
      organizationId: organizationTelemetry.organizationId,
      userId: sql<number | null>`${userId}`.as('user_id'),
      memberUserId: sql<number | null>`${memberUserId ?? null}`
        .as('member_user_id'),
      kind: sql<TelemetryEventKind>`${kind}`.as('kind'),
      data: sql<TelemetryUsageData>`${JSON.stringify(data)}`.as('data'),
    })
    .from(organizationTelemetry)
    .where(eq(organizationTelemetry.organizationId, organizationId)))
}

export function buildUsageTelemetry(
  db: DbClient,
  owner: { organizationId: number, userId: number },
  data: TelemetryUsageData,
) {
  return buildTelemetryEvent(db, owner, 'usage', {
    feature: data.feature,
    provider: data.provider,
    model: data.model.slice(0, MAX_TEXT_LENGTH),
    requests: data.requests,
    inputTokens: data.inputTokens,
    outputTokens: data.outputTokens,
    cost: data.cost,
    isEstimated: data.isEstimated,
  } satisfies TelemetryUsageData)
}

export function buildErrorTelemetry(
  db: DbClient,
  owner: { organizationId: number, userId: number },
  data: TelemetryErrorData,
) {
  return buildTelemetryEvent(db, owner, 'error', {
    feature: data.feature,
    provider: data.provider,
    model: data.model.slice(0, MAX_TEXT_LENGTH),
    error: data.error,
    status: data.status,
  } satisfies TelemetryErrorData)
}

function readText(value: unknown): string | undefined {
  return typeof value === 'string' && value
    ? value.slice(0, MAX_TEXT_LENGTH)
    : undefined
}

function readNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined
}

export interface AdminChange {
  organizationId: number
  /** Null when Besidka did it for nobody in particular. */
  actorUserId: number | null
}

/**
 * Reports what an owner or admin did, after it worked. Only the known details
 * are taken, so a caller can pass on what it writes to its own log. It never
 * throws: the change is done already.
 */
export async function recordAdminTelemetry(
  db: DbClient,
  change: AdminChange,
  action: TelemetryAdminAction,
  details: TelemetryAdminDetails & { memberUserId?: number } = {},
): Promise<void> {
  try {
    await buildTelemetryEvent(db, {
      organizationId: change.organizationId,
      userId: change.actorUserId,
      memberUserId: readNumber(details.memberUserId),
    }, 'admin', {
      action,
      feature: readText(details.feature),
      provider: readText(details.provider),
      host: readText(details.host),
      domain: readText(details.domain),
      role: readText(details.role),
      amount: readNumber(details.amount),
      models: readNumber(details.models),
    })
  } catch (exception) {
    log.error({
      action: 'organization-telemetry-not-recorded',
      attributes: {
        organizationTelemetry: { kind: 'admin', ...exceptionSummary(exception) },
      },
    })
  }
}

interface WaitUntilContext {
  cloudflare?: {
    context?: { waitUntil?: (promise: Promise<unknown>) => void }
  }
}

/** The same without a wait: the answer to the admin goes out at once. */
export function reportAdminChange(
  event: RequestEvent,
  change: AdminChange,
  action: TelemetryAdminAction,
  details: TelemetryAdminDetails & { memberUserId?: number } = {},
): void {
  const recorded = recordAdminTelemetry(useDb(), change, action, details)
  const context = (event.context as WaitUntilContext | undefined)
    ?.cloudflare?.context

  context?.waitUntil?.(recorded)
}

const TIMEOUT_NAMES = new Set(['TimeoutError', 'AI_TimeoutError'])

function readErrorField(exception: unknown, field: string): unknown {
  return exception !== null && typeof exception === 'object'
    ? (exception as Record<string, unknown>)[field]
    : undefined
}

function toRequestError(status: number): TelemetryRequestError {
  if (status === 401 || status === 403) {
    return 'key-rejected'
  }

  if (status === 402) {
    return 'no-credit'
  }

  if (status === 408 || status === 504) {
    return 'timeout'
  }

  if (status === 429) {
    return 'rate-limited'
  }

  return status >= 500 ? 'provider-error' : 'request-refused'
}

/**
 * The kind of an error and its status, never its text: providers repeat parts
 * of the prompt or of the key in there. Null when nobody failed, because the
 * person stopped the request.
 */
export function classifyRequestError(
  exception: unknown,
): Pick<TelemetryErrorData, 'error' | 'status'> | null {
  let current = exception

  for (let depth = 0; depth < 4 && current; depth += 1) {
    const name = readErrorField(current, 'name')

    if (name === 'AbortError' || name === 'ResponseAborted') {
      return null
    }

    if (typeof name === 'string' && TIMEOUT_NAMES.has(name)) {
      return { error: 'timeout', status: null }
    }

    const status = readErrorField(current, 'statusCode')
      ?? readErrorField(current, 'status')

    if (typeof status === 'number' && status >= 400 && status <= 599) {
      return { error: toRequestError(status), status }
    }

    current = readErrorField(current, 'lastError')
      ?? readErrorField(current, 'cause')
  }

  return { error: 'unknown', status: null }
}
