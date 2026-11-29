import { and, asc, eq, sql } from 'drizzle-orm'
import type { KVNamespace, R2Bucket } from '@cloudflare/workers-types'
import * as schema from '~~/server/db/schema'
import type { LoggerLike } from '~~/server/utils/files/logger'
import { checkGoogleByoAccess } from '~~/server/utils/google/byo-access'
import { disconnectGoogleConnection } from '~~/server/utils/google/connection'
import type { GoogleFetchOptions } from '~~/server/utils/google/http'

type DbClient = ReturnType<typeof useDb>

export const GOOGLE_BYO_GATE_SWEEP_LIMIT = 25
export const GOOGLE_BYO_GATE_SWEEP_CURSOR_KEY = 'google:byo-gate-sweep-cursor'
export const GOOGLE_BYO_GATE_SWEEP_CURSOR_TTL_SECONDS = 7 * 24 * 60 * 60

export interface GoogleByoGateSweepResult {
  checked: number
  ended: number
  failed: number
}

async function readSweepCursor(kv: KVNamespace): Promise<number> {
  try {
    const value = Number(await kv.get(GOOGLE_BYO_GATE_SWEEP_CURSOR_KEY))

    return Number.isInteger(value) && value > 0 ? value : 0
  } catch {
    return 0
  }
}

async function writeSweepCursor(
  kv: KVNamespace,
  cursor: number,
): Promise<void> {
  try {
    await kv.put(GOOGLE_BYO_GATE_SWEEP_CURSOR_KEY, String(cursor), {
      expirationTtl: GOOGLE_BYO_GATE_SWEEP_CURSOR_TTL_SECONDS,
    })
  } catch {
    return
  }
}

async function selectActiveByoRows(
  db: DbClient,
  afterId: number,
  limit: number,
) {
  const connections = schema.googleConnections

  return await db
    .select({
      rowId: sql<number>`${connections.id}`,
      userId: connections.userId,
    })
    .from(connections)
    .where(and(
      eq(connections.clientMode, 'byo'),
      eq(connections.status, 'active'),
      sql`${connections.id} > ${afterId}`,
    ))
    .orderBy(asc(connections.id))
    .limit(limit)
}

/**
 * Ends the bring-your-own connections of users who no longer pass the
 * `google.byo` gate (an unverified email, the flag turned off or killed
 * with `NUXT_FEATURES_DISABLED`, a grant or role removed, or the Labs opt-in
 * withdrawn). Each one is disconnected like a Disconnect: the grant is
 * revoked at Google (no client secret needed), the tokens are cleared and
 * the access-ended cleanup runs. Without this, such a row would stay
 * `active` with a restricted-scope refresh token nobody may use. A gate
 * check that cannot run (KV or D1 down) leaves the row alone. A run checks at
 * most 25 rows, one at a time, walking active rows in id order from a KV
 * cursor (`google:byo-gate-sweep-cursor`) and wrapping to the start after the
 * last page, so rows that pass the gate never starve the ones behind them.
 */
export async function endUngatedGoogleByoConnections(input: {
  db: DbClient
  kv: KVNamespace
  logger: LoggerLike
  storage?: Pick<R2Bucket, 'delete'>
  fetchOptions?: GoogleFetchOptions
  limit?: number
}): Promise<GoogleByoGateSweepResult> {
  const limit = input.limit ?? GOOGLE_BYO_GATE_SWEEP_LIMIT
  const result: GoogleByoGateSweepResult = { checked: 0, ended: 0, failed: 0 }
  const cursor = await readSweepCursor(input.kv)
  let rows = await selectActiveByoRows(input.db, cursor, limit)

  if (rows.length === 0 && cursor > 0) {
    rows = await selectActiveByoRows(input.db, 0, limit)
  }

  let lastRowId = 0

  for (const row of rows) {
    result.checked += 1
    lastRowId = Number(row.rowId)

    try {
      const verdict = await checkGoogleByoAccess({
        db: input.db,
        userId: row.userId,
        kv: input.kv,
      })

      if (verdict === 'allowed') {
        continue
      }

      await disconnectGoogleConnection({
        db: input.db,
        userId: row.userId,
        clientMode: 'byo',
        logger: input.logger,
        storage: input.storage,
        fetchOptions: input.fetchOptions,
      })
      result.ended += 1
    } catch (exception) {
      input.logger.set({
        attributes: {
          googleByoGateSweep: {
            userId: row.userId,
            error: exception instanceof Error ? exception.name : 'unknown',
          },
        },
      })
      result.failed += 1
    }
  }

  await writeSweepCursor(input.kv, rows.length === limit ? lastRowId : 0)

  return result
}
