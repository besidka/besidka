import { sql } from 'drizzle-orm'

type Db = ReturnType<typeof useDb>

export const FUNNEL_WINDOWS = [7, 30] as const

export type FunnelWindowDays = typeof FUNNEL_WINDOWS[number]

export interface FunnelStep {
  id:
    | 'signed_up'
    | 'key_added'
    | 'send_attempted'
    | 'replied'
    | 'send_failed'
    | 'key_check_failed'
  count: number
}

export interface FunnelFailureReason {
  event: 'first_send_failed' | 'key_check_failed'
  provider: string
  reason: string
  count: number
}

export interface ActivationFunnel {
  days: FunnelWindowDays
  steps: FunnelStep[]
  failureReasons: FunnelFailureReason[]
}

interface StepRow {
  signedUp: number | null
  keyAdded: number | null
  sendAttempted: number | null
  replied: number | null
  sendFailed: number | null
  keyCheckFailed: number | null
}

interface ReasonRow {
  event: FunnelFailureReason['event']
  provider: string | null
  reason: string | null
  count: number
}

const MAX_FAILURE_REASONS = 10

/**
 * The activation funnel for everyone whose `signup_completed` row falls in
 * the last `days` days: how many of that cohort reached each later step, at
 * any time, and the top reasons their first send or key check failed.
 * `first_send_attempted` exists only since 2026-12-09, so "tried to send"
 * also counts anyone with a failed send, a reply or a sent message in D1
 * (not in a chat branched from someone else's share, whose user messages
 * were copied): a later step is never larger than this one.
 * Counts only; no user ids, emails or names leave this function.
 */
export async function readActivationFunnel(
  db: Db,
  days: FunnelWindowDays,
  now: Date = new Date(),
): Promise<ActivationFunnel> {
  const since = Math.floor(now.getTime() / 1000) - days * 24 * 60 * 60
  const cohort = sql`
    SELECT user_id FROM user_activation_events
    WHERE event = 'signup_completed' AND created_at >= ${since}
  `
  const reached = (event: string) => {
    return sql`(
      SELECT count(DISTINCT user_id) FROM user_activation_events
      WHERE event = ${event} AND user_id IN (${cohort})
    )`
  }
  const sendAttempted = sql`(
    SELECT count(*) FROM (
      SELECT user_id FROM user_activation_events
      WHERE event IN (
        'first_send_attempted',
        'first_send_failed',
        'first_chat_message'
      )
        AND user_id IN (${cohort})
      UNION
      SELECT chats.user_id FROM chats
      INNER JOIN messages ON messages.chat_id = chats.id
      WHERE messages.role = 'user'
        AND chats.branched_from_share_slug IS NULL
        AND chats.user_id IN (${cohort})
    )
  )`

  const [stepRow] = await db.all<StepRow>(sql`
    SELECT
      (SELECT count(*) FROM (${cohort})) AS signedUp,
      ${reached('first_provider_key_added')} AS keyAdded,
      ${sendAttempted} AS sendAttempted,
      ${reached('first_chat_message')} AS replied,
      ${reached('first_send_failed')} AS sendFailed,
      ${reached('key_check_failed')} AS keyCheckFailed
  `)

  const reasonRows = await db.all<ReasonRow>(sql`
    SELECT event, provider, detail AS reason, count(*) AS count
    FROM user_activation_events
    WHERE event IN ('first_send_failed', 'key_check_failed')
      AND user_id IN (${cohort})
    GROUP BY event, provider, detail
    ORDER BY count DESC
    LIMIT ${MAX_FAILURE_REASONS}
  `)

  return {
    days,
    steps: [
      { id: 'signed_up', count: stepRow?.signedUp ?? 0 },
      { id: 'key_added', count: stepRow?.keyAdded ?? 0 },
      { id: 'send_attempted', count: stepRow?.sendAttempted ?? 0 },
      { id: 'replied', count: stepRow?.replied ?? 0 },
      { id: 'send_failed', count: stepRow?.sendFailed ?? 0 },
      { id: 'key_check_failed', count: stepRow?.keyCheckFailed ?? 0 },
    ],
    failureReasons: reasonRows.map((row) => {
      return {
        event: row.event,
        provider: row.provider ?? 'unknown',
        reason: row.reason ?? 'unknown',
        count: row.count,
      }
    }),
  }
}
