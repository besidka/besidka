import { sql } from 'drizzle-orm'
import { JEV_INJECTION_SCREENING } from '#shared/utils/jev-policy'
import { exceptionMessage } from '~~/server/utils/evlog-attributes'
import {
  screenTextsForInjection,
  splitTextForInjectionScreening,
} from '~~/server/utils/jev/injection-screening'
import type { Experimental_DecisionModel } from 'ai'
import type { JevLogger } from '~~/server/utils/jev/logging'
import { resolveJevRoleModel } from '~~/server/utils/jev/roles'
import { spaceKeyScope } from '~~/server/utils/keys/resolver'
import { getKnowledgeItemText } from '~~/server/utils/knowledge/text-store'
import { bumpKnowledgeVersion } from '~~/server/utils/knowledge/version'
import { hasUserLegalConsent } from '~~/server/utils/legal/consent'
import type { SpaceId } from '~~/server/utils/spaces/filters'

type DbClient = ReturnType<typeof useDb>

export interface UnscreenedQueueStore {
  get: (key: string) => Promise<string | null>
  put: (
    key: string,
    value: string,
    options?: { expirationTtl?: number },
  ) => Promise<unknown>
  delete: (key: string) => Promise<unknown>
  list: (options: { prefix: string, limit?: number }) => Promise<{
    keys: Array<{ name: string }>
  }>
}

export interface UnscreenedQueueLogger {
  set: (data: Record<string, unknown>) => void
}

export interface KnowledgeRescreenResult {
  listed: number
  clean: number
  flagged: number
  progressed: number
  failed: number
  abandoned: number
  dropped: number
  deferred: number
}

interface QueueProgress {
  attempts: number
  nextChunk: number
  updatedAt: number | null
}

type ItemOutcome = Exclude<
  keyof KnowledgeRescreenResult,
  'listed' | 'deferred'
>

interface QueuedItem {
  key: string
  userId: number
  projectId: number
  itemId: number
}

interface ItemSnapshot {
  /** The person whose folder in R2 has the text, see `projects`. */
  storageUserId: number
  projectId: number
  extractStatus: string
  updatedAt: number
}

const UNSCREENED_KEY_PREFIX = 'knowledge-unscreened:'
const UNSCREENED_KEY_PATTERN
  = /^knowledge-unscreened:u([1-9]\d*):p([1-9]\d*):i([1-9]\d*)$/
const QUEUED_MARKER = '1'

function isSafeId(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0
}

export function knowledgeUnscreenedKey(
  userId: number,
  projectId: number,
  itemId: number,
): string {
  return `${UNSCREENED_KEY_PREFIX}u${userId}:p${projectId}:i${itemId}`
}

function parseQueuedKey(key: string): QueuedItem | null {
  const match = UNSCREENED_KEY_PATTERN.exec(key)

  if (!match) {
    return null
  }

  const [userId, projectId, itemId] = [match[1], match[2], match[3]]
    .map(Number)

  if (!isSafeId(userId!) || !isSafeId(projectId!) || !isSafeId(itemId!)) {
    return null
  }

  return { key, userId: userId!, projectId: projectId!, itemId: itemId! }
}

/**
 * Queues items that ingest screening could not decide (a Jev failure or the
 * per-request call budget) for the knowledge sweep: one KV key per item,
 * `knowledge-unscreened:u<user>:p<project>:i<item>`, kept for
 * `JEV_INJECTION_SCREENING.rescreenQueueTtlSeconds`. The user is the person who
 * added the text, because the check runs with their consent and keys, and in
 * a shared project that is not always its owner. Writes are sequential
 * (Workers connection limit). A failed write is counted, never thrown: the
 * item then stays as it was stored, `ready` and unscreened.
 */
export async function queueUnscreenedKnowledgeItems(input: {
  userId: number
  projectId: number
  itemIds: number[]
  kv?: UnscreenedQueueStore
}): Promise<{ queued: number, failed: number }> {
  const kv = input.kv ?? useKV()
  const result = { queued: 0, failed: 0 }

  for (const itemId of input.itemIds) {
    try {
      await kv.put(
        knowledgeUnscreenedKey(input.userId, input.projectId, itemId),
        QUEUED_MARKER,
        { expirationTtl: JEV_INJECTION_SCREENING.rescreenQueueTtlSeconds },
      )
      result.queued++
    } catch {
      result.failed++
    }
  }

  return result
}

async function readItemSnapshot(
  db: DbClient,
  itemId: number,
): Promise<ItemSnapshot | null> {
  const [row] = await db.all<ItemSnapshot>(sql`
    select
      coalesce(project.knowledge_storage_user_id, project.user_id)
        as "storageUserId",
      item.project_id as "projectId",
      item.extract_status as "extractStatus",
      item.updated_at as "updatedAt"
    from project_knowledge_items as item
    inner join projects as project on project.id = item.project_id
    where item.id = ${itemId}
  `)

  return row ?? null
}

async function markItemFlagged(
  db: DbClient,
  item: QueuedItem,
  snapshot: ItemSnapshot,
): Promise<boolean> {
  const updated = await db.all<{ id: number }>(sql`
    update project_knowledge_items set extract_status = 'flagged'
    where id = ${item.itemId}
      and project_id = ${item.projectId}
      and extract_status = 'ready'
      and updated_at = ${snapshot.updatedAt}
    returning id
  `)

  if (updated.length === 0) {
    return false
  }

  await bumpKnowledgeVersion([item.projectId])

  return true
}

function isCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0
}

function parseProgress(value: string | null): QueueProgress {
  const progress: QueueProgress = { attempts: 0, nextChunk: 0, updatedAt: null }

  if (!value || value === QUEUED_MARKER) {
    return progress
  }

  try {
    const parsed = JSON.parse(value) as Partial<QueueProgress>

    return {
      attempts: isCount(parsed.attempts) ? parsed.attempts : 0,
      nextChunk: isCount(parsed.nextChunk) ? parsed.nextChunk : 0,
      updatedAt: isCount(parsed.updatedAt) ? parsed.updatedAt : null,
    }
  } catch {
    return progress
  }
}

function countCleanPrefix(verdicts: string[]): number {
  const firstUndecided = verdicts.findIndex(verdict => verdict !== 'clean')

  return firstUndecided === -1 ? verdicts.length : firstUndecided
}

/**
 * Screens the next `rescreenMaxCallsPerItem` chunks of one queued item and
 * keeps its progress in the KV value, so a long item advances over several
 * runs instead of timing out on every run. The chunks are the same
 * `splitTextForInjectionScreening` cut ingest uses; a changed `updated_at`
 * starts the item over. A call that fails counts one attempt, and after
 * `rescreenMaxAttempts` the item leaves the queue (`abandoned`) so it can
 * never hold the user's later items back.
 */
async function rescreenQueuedItem(input: {
  db: DbClient
  kv: UnscreenedQueueStore
  model: Experimental_DecisionModel
  item: QueuedItem
  snapshot: ItemSnapshot
  text: string
  abortSignal: AbortSignal
  logger?: UnscreenedQueueLogger
}): Promise<ItemOutcome> {
  const { kv, item, snapshot } = input
  const stored = parseProgress(await kv.get(item.key))
  const progress: QueueProgress = stored.updatedAt === snapshot.updatedAt
    ? stored
    : { attempts: stored.attempts, nextChunk: 0, updatedAt: snapshot.updatedAt }
  const chunks = splitTextForInjectionScreening(input.text)
  const batch = chunks.slice(
    progress.nextChunk,
    progress.nextChunk + JEV_INJECTION_SCREENING.rescreenMaxCallsPerItem,
  )
  const verdicts = batch.length === 0
    ? []
    : await screenTextsForInjection({
      model: input.model,
      texts: batch,
      source: 'knowledge',
      timeoutMs: JEV_INJECTION_SCREENING.timeoutMs,
      maxCalls: JEV_INJECTION_SCREENING.rescreenMaxCallsPerItem,
      abortSignal: input.abortSignal,
      logger: input.logger as JevLogger | undefined,
    })

  if (verdicts.includes('flagged')) {
    await kv.delete(item.key)

    return await markItemFlagged(input.db, item, snapshot)
      ? 'flagged'
      : 'dropped'
  }

  const nextChunk = progress.nextChunk + countCleanPrefix(verdicts)

  if (nextChunk >= chunks.length) {
    await kv.delete(item.key)

    return 'clean'
  }

  const isFailed = countCleanPrefix(verdicts) < batch.length
  const attempts = progress.attempts + (isFailed ? 1 : 0)

  if (attempts >= JEV_INJECTION_SCREENING.rescreenMaxAttempts) {
    await kv.delete(item.key)

    return 'abandoned'
  }

  await kv.put(
    item.key,
    JSON.stringify({ attempts, nextChunk, updatedAt: snapshot.updatedAt }),
    { expirationTtl: JEV_INJECTION_SCREENING.rescreenQueueTtlSeconds },
  )

  return isFailed ? 'failed' : 'progressed'
}

interface QueuedGroup {
  userId: number
  organizationId: SpaceId
  items: QueuedItem[]
}

/** One group per person and space, because a space has its own keys. */
async function groupByKeyOwner(
  db: DbClient,
  items: QueuedItem[],
): Promise<QueuedGroup[]> {
  const groups = new Map<string, QueuedGroup>()
  const spaces = new Map<number, SpaceId>()
  const projectIds = [...new Set(items.map(item => item.projectId))]

  if (projectIds.length > 0) {
    const rows = await db.all<{ id: number, organizationId: SpaceId }>(sql`
      select id, organization_id as "organizationId"
      from projects
      where id in ${projectIds}
    `)

    for (const row of rows) {
      spaces.set(row.id, row.organizationId)
    }
  }

  for (const item of items) {
    const organizationId = spaces.get(item.projectId) ?? null
    const key = `${item.userId}:${organizationId ?? ''}`
    const group = groups.get(key)
      ?? { userId: item.userId, organizationId, items: [] }

    group.items.push(item)
    groups.set(key, group)
  }

  return [...groups.values()]
}

/**
 * Re-screens items queued by `queueUnscreenedKnowledgeItems`, from the
 * hourly knowledge sweep. One KV list page of at most `maxItems` keys is
 * read, then users are handled one at a time, items one at a time, until
 * `deadlineMs`:
 *
 * - Without a current legal consent the user's items are deferred (no Jev
 *   call), and they expire with the queue TTL if consent never comes back.
 * - Without a TypeSafe AI key, or with the role switched off, the user's
 *   keys are dropped: that is the behavior without a key.
 * - An item that is gone, moved, or no longer `ready` (flagged, allowed,
 *   re-extracted) is dropped.
 * - Otherwise `rescreenQueuedItem` screens the next chunks of the current
 *   text with the background timeout. `clean` drops the key; `flagged` sets
 *   the status, guarded on `updated_at` so a note edited meanwhile is never
 *   flagged for its old text, and bumps `knowledge_version` so the pack
 *   drops it; an item with chunks left keeps its progress; a failed call
 *   counts an attempt, and the run goes on with the user's next item.
 *
 * Logs counts only, under `attributes.injectionScreeningJev` (per Jev call)
 * and the sweep result.
 */
export async function rescreenUnscreenedKnowledgeItems(input: {
  maxItems: number
  deadlineMs: number
  db?: DbClient
  kv?: UnscreenedQueueStore
  logger?: UnscreenedQueueLogger
}): Promise<KnowledgeRescreenResult> {
  const db = input.db ?? useDb()
  const kv = input.kv ?? useKV()
  const result: KnowledgeRescreenResult = {
    listed: 0,
    clean: 0,
    flagged: 0,
    progressed: 0,
    failed: 0,
    abandoned: 0,
    dropped: 0,
    deferred: 0,
  }

  function remainingMs(): number {
    return input.deadlineMs - Date.now()
  }

  const page = await kv.list({
    prefix: UNSCREENED_KEY_PREFIX,
    limit: Math.max(input.maxItems, 1),
  })
  const queued: QueuedItem[] = []

  result.listed = page.keys.length

  for (const { name } of page.keys) {
    const item = parseQueuedKey(name)

    if (item) {
      queued.push(item)
      continue
    }

    await kv.delete(name)
    result.dropped++
  }

  const groups = await groupByKeyOwner(db, queued)

  for (const { userId, organizationId, items } of groups) {
    if (remainingMs() <= 0) {
      result.deferred += items.length
      continue
    }

    if (!await hasUserLegalConsent(userId, db)) {
      result.deferred += items.length
      continue
    }

    const model = await resolveJevRoleModel({
      db,
      scope: spaceKeyScope(userId, organizationId, 'checks'),
      role: 'injectionScreening',
      logger: input.logger as JevLogger | undefined,
    })

    if (!model) {
      for (const item of items) {
        await kv.delete(item.key)
      }

      result.dropped += items.length
      continue
    }

    for (const [index, item] of items.entries()) {
      if (remainingMs() <= 0) {
        result.deferred += items.length - index
        break
      }

      const snapshot = await readItemSnapshot(db, item.itemId)

      if (
        !snapshot
        || snapshot.projectId !== item.projectId
        || snapshot.extractStatus !== 'ready'
      ) {
        await kv.delete(item.key)
        result.dropped++
        continue
      }

      const text = await getKnowledgeItemText({
        userId: snapshot.storageUserId,
        projectId: item.projectId,
        itemId: item.itemId,
      })

      if (text === null) {
        await kv.delete(item.key)
        result.dropped++
        continue
      }

      const outcome = await rescreenQueuedItem({
        db,
        kv,
        model,
        item,
        snapshot,
        text,
        abortSignal: AbortSignal.timeout(Math.max(remainingMs(), 1)),
        logger: input.logger,
      })

      result[outcome]++
    }
  }

  return result
}

/**
 * `rescreenUnscreenedKnowledgeItems` for the sweep: a failure is logged and
 * never stops the R2 garbage collection that runs after it.
 */
export async function rescreenUnscreenedKnowledgeItemsSafely(input: {
  maxItems: number
  deadlineMs: number
  db?: DbClient
  kv?: UnscreenedQueueStore
  logger?: UnscreenedQueueLogger
}): Promise<KnowledgeRescreenResult | null> {
  try {
    return await rescreenUnscreenedKnowledgeItems(input)
  } catch (exception) {
    input.logger?.set({
      attributes: {
        knowledgeRescreenFailure: { error: exceptionMessage(exception) },
      },
    })

    return null
  }
}
