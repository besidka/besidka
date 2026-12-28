import { createError } from 'evlog'
import { and, eq, or, sql } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import type {
  ComplianceBlockedCounts,
  MemoryCategory,
  MemoryEntry,
  MemoryEntryInput,
  MemoryEntryPatch,
  MemoryOrigin,
  MemorySensitiveCategory,
  MemorySensitivity,
  NeverStoreKind,
} from '#shared/types/memory.d'
import type {
  MemoryEntryGroup,
  MemoryEntryLimits,
  MemoryExport,
} from '#shared/types/memory-api.d'
import {
  MEMORY_LIMITS,
  MEMORY_SETTING_DEFAULTS,
  alwaysInjectedMemoryCategories,
  memoryCategories,
  SENSITIVE_TOPIC_REFUSAL_MESSAGE,
  neverStoreKinds,
} from '#shared/utils/memory-policy'
import {
  memoryEntryInputSchema,
  memoryEntryPatchSchema,
} from '#shared/utils/memory-schemas'
import * as schema from '~~/server/db/schema'
import {
  decodePublicId,
  encodePublicId,
} from '~~/server/utils/custom-db-types'
import {
  evaluateMemoryEntry,
  recordBlockedCounts,
  recordSensitiveDetection,
} from '~~/server/utils/memory/compliance'
import {
  slugifyMemoryTitle,
  suffixMemorySlug,
} from '~~/server/utils/memory/entry-slug'
import { assertMemoryJevAllowed } from '~~/server/utils/memory/jev-check'
import type { MemoryJevChecker } from '~~/server/utils/memory/jev-check'
import { isOpenProject } from '~~/server/utils/projects/access'
import type { SpaceId } from '~~/server/utils/spaces/filters'
import {
  isAccountMemoryInSpace,
  isMemoryEntryInGivenSpace,
  isMemoryEntryInReachableSpace,
  isMemoryEntryInSpace,
  isMemoryEntryKeptInSpace,
} from '~~/server/utils/spaces/memory'

type DbClient = ReturnType<typeof useDb>

export type MemoryEntryRow = typeof schema.memoryEntries.$inferSelect

/**
 * `account` and `all` are about one space: null is the personal one, a number
 * is what the person keeps inside that organization (BES-792).
 */
export type MemoryScopeFilter
  = | { kind: 'account', spaceId: SpaceId }
    | { kind: 'project', projectId: string }
    | { kind: 'all', spaceId: SpaceId }

/** Where private memory of a person is: in a project, else in a space. */
export interface MemoryPlace {
  projectId: string | null
  spaceId: SpaceId
}

export interface MemoryWriteLogger {
  set: (fields: Record<string, unknown>) => void
}

export interface MemoryWriteContext {
  db: DbClient
  userId: number
  /** The space of an entry without a project. */
  spaceId: SpaceId
  logger?: MemoryWriteLogger
  jev?: MemoryJevChecker | null
}

export interface CreateMemoryEntryOptions {
  input: MemoryEntryInput
  origin: MemoryOrigin
  sourceChatIds?: string[]
  sourceMessageId?: string | null
  complianceOrigin: string
}

export interface UpdateMemoryEntryOptions {
  id: string
  /** Only an entry of this space, else of any that the user can open. */
  onlyInSpaceId?: SpaceId
  patch: MemoryEntryPatch
  origin?: MemoryOrigin
  sourceChatIds?: string[]
  sourceMessageId?: string | null
  complianceOrigin: string
}

const NOOP_LOGGER: MemoryWriteLogger = {
  set: () => {},
}

const SINGLETON_CATEGORIES: readonly string[] = alwaysInjectedMemoryCategories

const SLUG_RACE_RETRIES = 5

const MAX_ERROR_CAUSE_DEPTH = 5

export function toMemoryEntryWire(row: MemoryEntryRow): MemoryEntry {
  return {
    id: row.id,
    projectId: row.projectId,
    organizationId: row.organizationId,
    category: row.category,
    slug: row.slug,
    title: row.title,
    description: row.description,
    body: row.body,
    sensitivity: row.sensitivity,
    sensitiveCategory: row.sensitiveCategory,
    origin: row.origin,
    sourceChatIds: row.sourceChatIds,
    sourceMessageId: row.sourceMessageId,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
  }
}

export function getMemoryEntryLimits(): MemoryEntryLimits {
  return {
    maxAccountEntries: MEMORY_LIMITS.maxAccountEntries,
    maxProjectEntries: MEMORY_LIMITS.maxProjectEntries,
    maxBodyBytes: MEMORY_LIMITS.maxBodyBytes,
    maxAlwaysInjectedBodyBytes: MEMORY_LIMITS.maxAlwaysInjectedBodyBytes,
    maxDescriptionChars: MEMORY_LIMITS.maxDescriptionChars,
    maxTitleChars: MEMORY_LIMITS.maxTitleChars,
  }
}

export function groupMemoryEntries(
  entries: MemoryEntry[],
): MemoryEntryGroup[] {
  return memoryCategories.map((category) => {
    return {
      category,
      entries: entries.filter((entry) => {
        return entry.category === category
      }),
    }
  })
}

function isSingletonCategory(category: string): boolean {
  return SINGLETON_CATEGORIES.includes(category)
}

function isUniqueViolation(exception: unknown): boolean {
  let current: unknown = exception

  for (let depth = 0; depth < MAX_ERROR_CAUSE_DEPTH; depth++) {
    if (!(current instanceof Error)) {
      return false
    }

    if (current.message.includes('UNIQUE constraint failed')) {
      return true
    }

    current = current.cause
  }

  return false
}

function createNotFoundError(message: string) {
  return createError({
    message,
    status: 404,
  })
}

function createUniqueConflictError(category: MemoryCategory) {
  if (isSingletonCategory(category)) {
    return createError({
      message: `The ${category} entry already exists, edit it instead`,
      status: 409,
      why: `Only one ${category} entry is kept per scope.`,
      fix: `Edit the existing ${category} entry instead of creating another.`,
    })
  }

  return createError({
    message: 'An entry with this name already exists',
    status: 409,
    why: 'Another entry in this category already uses this name.',
    fix: 'Choose a different title or edit the existing entry.',
  })
}

const SAVED_TEXT_SENTENCE = 'It is in the text already saved in this entry.'

const SAVED_TEXT_FIX = 'Edit the saved title, description or body to '
  + 'remove it, or cancel and delete the entry.'

function createSensitiveTopicError(
  detectedCategories: MemorySensitiveCategory[],
  isInSavedText: boolean,
) {
  const detected = detectedCategories.length > 0
    ? `This entry looks like sensitive data (${detectedCategories.join(', ')}).`
    : 'This entry is marked sensitive.'

  return createError({
    message: SENSITIVE_TOPIC_REFUSAL_MESSAGE,
    status: 422,
    why: isInSavedText ? `${detected} ${SAVED_TEXT_SENTENCE}` : detected,
    fix: isInSavedText
      ? SAVED_TEXT_FIX
      : 'Remove the sensitive details and save again.',
  })
}

export function describeMemoryPlace(place: MemoryPlace): string {
  if (place.projectId !== null) {
    return 'a project'
  }

  return place.spaceId === null
    ? 'your account memory'
    : 'your memory of an organization'
}

function createLimitError(place: MemoryPlace) {
  const cap = place.projectId === null
    ? MEMORY_LIMITS.maxAccountEntries
    : MEMORY_LIMITS.maxProjectEntries

  return createError({
    message: 'Memory limit reached',
    status: 409,
    why: `At most ${cap} entries fit in ${describeMemoryPlace(place)}.`,
    fix: 'Delete or merge an existing entry first.',
  })
}

/**
 * Refuses an entry the compliance gate rejects with a 422 that names what was
 * detected. `isInSavedText` marks an edit refused because of text the entry
 * already holds (saved before a rule existed, or a field the edit did not
 * touch), so the copy says the saved text has to change or the entry can be
 * deleted; deleting never runs the gate.
 */
export function assertEntryAllowed(
  check: {
    verdict: ReturnType<typeof evaluateMemoryEntry>
    complianceOrigin: string
    isInSavedText?: boolean
  },
  logger: MemoryWriteLogger,
): void {
  const { verdict, complianceOrigin } = check
  const isInSavedText = check.isInSavedText ?? false

  if (verdict.allowed) {
    return
  }

  if (verdict.reason === 'sensitive-topic') {
    recordSensitiveDetection(
      verdict.detectedCategories,
      logger,
      complianceOrigin,
    )

    throw createSensitiveTopicError(verdict.detectedCategories, isInSavedText)
  }

  const blocked: ComplianceBlockedCounts = {}

  for (const kind of verdict.kinds) {
    blocked[kind] = 1
  }

  recordBlockedCounts(blocked, logger, complianceOrigin)

  const detected = `Detected: ${describeNeverStoreKinds(verdict.kinds)}.`

  throw createError({
    message: 'This memory contains data that cannot be stored',
    status: 422,
    why: isInSavedText ? `${detected} ${SAVED_TEXT_SENTENCE}` : detected,
    fix: isInSavedText
      ? SAVED_TEXT_FIX
      : 'Remove the flagged data from the memory and save again.',
  })
}

function readDeclaredSensitivity(declared: {
  sensitivity?: MemorySensitivity
  sensitiveCategory?: MemorySensitiveCategory | null
}): MemorySensitivity {
  if (
    declared.sensitivity === 'special'
    || (declared.sensitiveCategory ?? null) !== null
  ) {
    return 'special'
  }

  return 'none'
}

function describeNeverStoreKinds(kinds: NeverStoreKind[]): string {
  return neverStoreKinds
    .filter((kind) => {
      return kinds.includes(kind.id)
    })
    .map((kind) => {
      return `${kind.label} (${kind.id})`
    })
    .join(', ')
}

function throwInvalidEntry(message: string): never {
  throw createError({
    message: 'Invalid memory entry',
    status: 400,
    why: message,
    fix: 'Fix the flagged fields and try again.',
  })
}

function decodeId(publicId: string): number | null {
  try {
    const decodedId = decodePublicId(publicId)

    return Number.isSafeInteger(decodedId) ? decodedId : null
  } catch {
    return null
  }
}

function normalizeSourceChatIds(sourceChatIds: string[] | undefined): string[] {
  if (!sourceChatIds) {
    return []
  }

  return [...new Set(sourceChatIds)].slice(-MEMORY_LIMITS.maxSourceChatIds)
}

/**
 * The entries of one place. The caller has checked that the person can open
 * the project, or is a member of the organization.
 */
export function isInMemoryPlace(place: MemoryPlace): SQL | undefined {
  return place.projectId === null
    ? isAccountMemoryInSpace(place.spaceId)
    : eq(schema.memoryEntries.projectId, place.projectId)
}

async function resolveOpenProjectId(
  db: DbClient,
  userId: number,
  projectId: string,
): Promise<number> {
  const decodedProjectId = decodeId(projectId)

  if (decodedProjectId === null) {
    throw createNotFoundError('Project not found')
  }

  const [project] = await db
    .select({ id: schema.projects.id })
    .from(schema.projects)
    .where(and(
      eq(schema.projects.id, projectId),
      isOpenProject(schema.projects, userId),
    ))
    .limit(1)

  if (!project) {
    throw createNotFoundError('Project not found')
  }

  return decodedProjectId
}

/** Everybody who can open a project has private notes in it (BES-824). */
export async function assertMemoryProject(
  db: DbClient,
  userId: number,
  projectId: string,
): Promise<void> {
  await resolveOpenProjectId(db, userId, projectId)
}

async function selectOwnedRow(
  db: DbClient,
  userId: number,
  id: string,
  spaceId?: SpaceId,
): Promise<MemoryEntryRow | null> {
  if (decodeId(id) === null) {
    return null
  }

  const [row] = await db
    .select()
    .from(schema.memoryEntries)
    .where(and(
      eq(schema.memoryEntries.id, id),
      eq(schema.memoryEntries.userId, userId),
      isMemoryEntryInGivenSpace(spaceId),
    ))
    .limit(1)

  return row ?? null
}

/** With `spaceId` only an entry of that space, else of any open one. */
export async function getMemoryEntry(options: {
  db: DbClient
  userId: number
  id: string
  spaceId?: SpaceId
}): Promise<MemoryEntry | null> {
  const row = await selectOwnedRow(
    options.db,
    options.userId,
    options.id,
    options.spaceId,
  )

  return row ? toMemoryEntryWire(row) : null
}

export async function findMemoryEntryBySlug(options: {
  db: DbClient
  userId: number
  place: MemoryPlace
  category: MemoryCategory
  slug: string
}): Promise<MemoryEntry | null> {
  const [row] = await options.db
    .select()
    .from(schema.memoryEntries)
    .where(and(
      eq(schema.memoryEntries.userId, options.userId),
      eq(schema.memoryEntries.category, options.category),
      eq(schema.memoryEntries.slug, options.slug),
      isInMemoryPlace(options.place),
      isMemoryEntryInReachableSpace(),
    ))
    .limit(1)

  return row ? toMemoryEntryWire(row) : null
}

function sortMemoryEntries(entries: MemoryEntry[]): MemoryEntry[] {
  return entries.sort((first, second) => {
    const categoryOrder = memoryCategories.indexOf(first.category)
      - memoryCategories.indexOf(second.category)

    if (categoryOrder !== 0) {
      return categoryOrder
    }

    return first.title.localeCompare(second.title)
      || first.slug.localeCompare(second.slug)
  })
}

async function buildScopeCondition(
  db: DbClient,
  userId: number,
  scope: MemoryScopeFilter,
) {
  if (scope.kind === 'all') {
    return isMemoryEntryInSpace(scope.spaceId)
  }

  if (scope.kind === 'account') {
    return isAccountMemoryInSpace(scope.spaceId)
  }

  await assertMemoryProject(db, userId, scope.projectId)

  return eq(schema.memoryEntries.projectId, scope.projectId)
}

export async function listMemoryEntries(options: {
  db: DbClient
  userId: number
  scope: MemoryScopeFilter
}): Promise<MemoryEntry[]> {
  const scopeCondition = await buildScopeCondition(
    options.db,
    options.userId,
    options.scope,
  )

  const rows = await options.db
    .select()
    .from(schema.memoryEntries)
    .where(and(
      eq(schema.memoryEntries.userId, options.userId),
      scopeCondition,
    ))

  return sortMemoryEntries(rows.map(toMemoryEntryWire))
}

export interface GuardedInsertValues {
  userId: number
  decodedProjectId: number | null
  /** Counts only without a project: an entry of a project follows it. */
  spaceId: SpaceId
  category: MemoryCategory
  slug: string
  title: string
  description: string
  body: string
  origin: MemoryOrigin
  sourceChatIds: string[]
  sourceMessageId: string | null
  requiredChatId?: number | null
}

interface GuardedInsertRow {
  id: number
  updatedAt: Date
}

/**
 * Asked again by every insert, so a person who just lost access adds nothing.
 */
export function buildMemoryAccessGuard(
  values: Pick<GuardedInsertValues, 'userId' | 'decodedProjectId' | 'spaceId'>,
): SQL {
  const { organizationMembers, organizations, projects } = schema

  if (values.decodedProjectId !== null) {
    return sql`exists (
      select 1 from ${projects}
      where ${projects.id} = ${values.decodedProjectId}
        and ${isOpenProject(projects, values.userId)}
    )`
  }

  return values.spaceId === null
    ? sql`1 = 1`
    : sql`exists (
      select 1 from ${organizationMembers}
      inner join ${organizations}
        on ${organizations.id} = ${organizationMembers.organizationId}
        and ${organizations.suspendedAt} is null
      where ${organizationMembers.organizationId} = ${values.spaceId}
        and ${organizationMembers.userId} = ${values.userId}
    )`
}

async function runGuardedInsert(
  db: DbClient,
  values: GuardedInsertValues,
): Promise<GuardedInsertRow | null> {
  const timestamp = Math.floor(Date.now() / 1000)
  const cap = values.decodedProjectId === null
    ? MEMORY_LIMITS.maxAccountEntries
    : MEMORY_LIMITS.maxProjectEntries
  const organizationId = values.decodedProjectId === null
    ? values.spaceId
    : null
  const chatGuard = values.requiredChatId === undefined
    || values.requiredChatId === null
    ? sql`1 = 1`
    : sql`exists (select 1 from chats where id = ${values.requiredChatId} and user_id = ${values.userId} and memory_excluded is not 1 and google_data_at is null)`

  const rows = await db.all<{ id: number, updated_at: number }>(sql`
    insert into memory_entries (
      created_at, updated_at, user_id, project_id, organization_id, category,
      slug, title, description, body, sensitivity, sensitive_category, origin,
      source_chat_ids, source_message_id
    )
    select
      ${timestamp}, ${timestamp}, ${values.userId},
      ${values.decodedProjectId}, ${organizationId}, ${values.category},
      ${values.slug}, ${values.title}, ${values.description}, ${values.body},
      'none', null, ${values.origin},
      ${JSON.stringify(values.sourceChatIds)}, ${values.sourceMessageId}
    where (
      select count(*) from memory_entries
      where user_id = ${values.userId}
        and project_id is ${values.decodedProjectId}
        and organization_id is ${organizationId}
    ) < ${cap}
    and ${buildMemoryAccessGuard(values)}
    and ${chatGuard}
    returning id, updated_at
  `)

  const [row] = rows

  return row
    ? { id: Number(row.id), updatedAt: new Date(Number(row.updated_at) * 1000) }
    : null
}

/**
 * The guarded insert behind every memory write, for callers that pick the slug
 * themselves (the extraction applier). It lands only while the account or
 * project scope is under its entry cap, the user can open the project or is a
 * member of the organization and, when `requiredChatId` is set, that chat still
 * exists, belongs to the user and is not excluded from memory, all inside the
 * one `insert ... select` statement, so a chat deleted or excluded after the
 * caller's last read can never gain an entry. Returns the new row's public id
 * and edit time, or `null` when a guard refused it; a slug collision throws the
 * database's unique-constraint error.
 */
export async function insertGuardedMemoryEntry(
  db: DbClient,
  values: GuardedInsertValues,
): Promise<{ id: string, updatedAt: Date } | null> {
  const row = await runGuardedInsert(db, values)

  return row ? { id: encodePublicId(row.id), updatedAt: row.updatedAt } : null
}

async function throwInsertRejection(
  db: DbClient,
  values: GuardedInsertValues,
  place: MemoryPlace,
): Promise<never> {
  if (place.projectId !== null) {
    await assertMemoryProject(db, values.userId, place.projectId)
  }

  if (isSingletonCategory(values.category)) {
    const [existingSingleton] = await db
      .select({ id: schema.memoryEntries.id })
      .from(schema.memoryEntries)
      .where(and(
        eq(schema.memoryEntries.userId, values.userId),
        eq(schema.memoryEntries.category, values.category),
        isInMemoryPlace(place),
      ))
      .limit(1)

    if (existingSingleton) {
      throw createUniqueConflictError(values.category)
    }
  }

  const [counted] = await db
    .select({ total: sql<number>`count(*)`.mapWith(Number) })
    .from(schema.memoryEntries)
    .where(and(
      eq(schema.memoryEntries.userId, values.userId),
      isInMemoryPlace(place),
    ))
  const cap = place.projectId === null
    ? MEMORY_LIMITS.maxAccountEntries
    : MEMORY_LIMITS.maxProjectEntries

  if (Number(counted?.total ?? 0) >= cap) {
    throw createLimitError(place)
  }

  throw createError({
    message: 'The memory entry could not be saved',
    status: 409,
    why: 'The memory changed while it was being saved.',
    fix: 'Try again.',
  })
}

async function readTakenSlugs(
  db: DbClient,
  userId: number,
  place: MemoryPlace,
  category: MemoryCategory,
): Promise<Set<string>> {
  const rows = await db
    .select({ slug: schema.memoryEntries.slug })
    .from(schema.memoryEntries)
    .where(and(
      eq(schema.memoryEntries.userId, userId),
      eq(schema.memoryEntries.category, category),
      isInMemoryPlace(place),
    ))

  return new Set(rows.map((row) => {
    return row.slug
  }))
}

function findFirstFreeSlugAttempt(
  baseSlug: string,
  takenSlugs: Set<string>,
): number {
  let attempt = 1

  while (takenSlugs.has(suffixMemorySlug(baseSlug, attempt))) {
    attempt += 1
  }

  return attempt
}

async function insertEntryWithSlug(
  db: DbClient,
  values: Omit<GuardedInsertValues, 'slug'>,
  slugPlan: { fixedSlug: string | null, baseSlug: string },
  place: MemoryPlace,
): Promise<number> {
  let attempt = 1

  if (slugPlan.fixedSlug === null) {
    const takenSlugs = await readTakenSlugs(
      db,
      values.userId,
      place,
      values.category,
    )

    attempt = findFirstFreeSlugAttempt(slugPlan.baseSlug, takenSlugs)
  }

  const lastAttempt = attempt + SLUG_RACE_RETRIES

  for (; attempt <= lastAttempt; attempt++) {
    const slug = slugPlan.fixedSlug
      ?? suffixMemorySlug(slugPlan.baseSlug, attempt)
    const insertValues = { ...values, slug }

    try {
      const inserted = await runGuardedInsert(db, insertValues)

      if (inserted === null) {
        return await throwInsertRejection(db, insertValues, place)
      }

      return inserted.id
    } catch (exception) {
      if (!isUniqueViolation(exception)) {
        throw exception
      }

      if (slugPlan.fixedSlug !== null) {
        throw createUniqueConflictError(values.category)
      }
    }
  }

  throw createUniqueConflictError(values.category)
}

export async function createMemoryEntry(
  context: MemoryWriteContext,
  options: CreateMemoryEntryOptions,
): Promise<MemoryEntry> {
  const { db, userId, spaceId } = context
  const logger = context.logger ?? NOOP_LOGGER
  const parsed = memoryEntryInputSchema.safeParse(options.input)

  if (!parsed.success) {
    return throwInvalidEntry(parsed.error.message)
  }

  const input = parsed.data
  const projectId = input.projectId ?? null

  const decodedProjectId = projectId === null
    ? null
    : await resolveOpenProjectId(db, userId, projectId)

  assertEntryAllowed({
    verdict: evaluateMemoryEntry({
      title: input.title,
      description: input.description,
      body: input.body,
      sensitivity: readDeclaredSensitivity(input),
    }),
    complianceOrigin: options.complianceOrigin,
  }, logger)

  await assertMemoryJevAllowed(context.jev, input)

  const fixedSlug = isSingletonCategory(input.category)
    ? input.category
    : null

  const insertedId = await insertEntryWithSlug(
    db,
    {
      userId,
      decodedProjectId,
      spaceId,
      category: input.category,
      title: input.title,
      description: input.description,
      body: input.body,
      origin: options.origin,
      sourceChatIds: normalizeSourceChatIds(options.sourceChatIds),
      sourceMessageId: options.sourceMessageId ?? null,
    },
    { fixedSlug, baseSlug: slugifyMemoryTitle(input.title) },
    { projectId, spaceId },
  )

  const row = await selectOwnedRow(db, userId, encodePublicId(insertedId))

  if (!row) {
    throw createNotFoundError('Memory entry not found')
  }

  return toMemoryEntryWire(row)
}

interface MergedMemoryFields {
  category: MemoryCategory
  title: string
  description: string
  body: string
}

function mergeMemoryPatch(
  stored: MemoryEntryRow,
  patch: MemoryEntryPatch,
): MergedMemoryFields {
  return {
    category: patch.category ?? stored.category,
    title: patch.title ?? stored.title,
    description: patch.description ?? stored.description,
    body: patch.body ?? stored.body,
  }
}

export async function updateMemoryEntry(
  context: MemoryWriteContext,
  options: UpdateMemoryEntryOptions,
): Promise<{ entry: MemoryEntry, previous: MemoryEntry }> {
  const { db, userId } = context
  const logger = context.logger ?? NOOP_LOGGER

  const parsedPatch = memoryEntryPatchSchema.safeParse(options.patch)

  if (!parsedPatch.success) {
    return throwInvalidEntry(parsedPatch.error.message)
  }

  const stored = await selectOwnedRow(
    db,
    userId,
    options.id,
    options.onlyInSpaceId,
  )

  if (!stored) {
    throw createNotFoundError('Memory entry not found')
  }

  const merged = mergeMemoryPatch(stored, parsedPatch.data)
  const parsedMerged = memoryEntryInputSchema.safeParse(merged)

  if (!parsedMerged.success) {
    return throwInvalidEntry(parsedMerged.error.message)
  }

  const mergedVerdict = evaluateMemoryEntry({
    title: parsedMerged.data.title,
    description: parsedMerged.data.description,
    body: parsedMerged.data.body,
    sensitivity: readDeclaredSensitivity(parsedPatch.data),
  })

  assertEntryAllowed({
    verdict: mergedVerdict,
    complianceOrigin: options.complianceOrigin,
    isInSavedText: !mergedVerdict.allowed
      && !evaluateMemoryEntry({
        title: stored.title,
        description: stored.description,
        body: stored.body,
        sensitivity: 'none',
      }).allowed,
  }, logger)

  await assertMemoryJevAllowed(context.jev, parsedMerged.data)

  const movesIntoSingleton = merged.category !== stored.category
    && isSingletonCategory(merged.category)

  try {
    const [updated] = await db
      .update(schema.memoryEntries)
      .set({
        category: parsedMerged.data.category,
        title: parsedMerged.data.title,
        description: parsedMerged.data.description,
        body: parsedMerged.data.body,
        updatedAt: new Date(),
        ...(movesIntoSingleton ? { slug: merged.category } : {}),
        ...(options.origin ? { origin: options.origin } : {}),
        ...(options.sourceChatIds
          ? { sourceChatIds: normalizeSourceChatIds(options.sourceChatIds) }
          : {}),
        ...(options.sourceMessageId !== undefined
          ? { sourceMessageId: options.sourceMessageId }
          : {}),
      })
      .where(and(
        eq(schema.memoryEntries.id, options.id),
        eq(schema.memoryEntries.userId, userId),
        isMemoryEntryInReachableSpace(),
      ))
      .returning()

    if (!updated) {
      return await throwUpdateRejection(db, userId, options.id)
    }

    return {
      entry: toMemoryEntryWire(updated),
      previous: toMemoryEntryWire(stored),
    }
  } catch (exception) {
    if (isUniqueViolation(exception)) {
      throw createUniqueConflictError(merged.category)
    }

    throw exception
  }
}

async function throwUpdateRejection(
  db: DbClient,
  userId: number,
  id: string,
): Promise<never> {
  const stillStored = await selectOwnedRow(db, userId, id)

  if (!stillStored) {
    throw createNotFoundError('Memory entry not found')
  }

  throw createError({
    message: 'The memory entry could not be saved',
    status: 409,
    why: 'The memory changed while it was being saved.',
    fix: 'Try again.',
  })
}

export async function deleteMemoryEntry(options: {
  db: DbClient
  userId: number
  id: string
  spaceId?: SpaceId
}): Promise<MemoryEntry | null> {
  if (decodeId(options.id) === null) {
    return null
  }

  const [deleted] = await options.db
    .delete(schema.memoryEntries)
    .where(and(
      eq(schema.memoryEntries.id, options.id),
      eq(schema.memoryEntries.userId, options.userId),
      isMemoryEntryInGivenSpace(options.spaceId),
    ))
    .returning()

  return deleted ? toMemoryEntryWire(deleted) : null
}

/**
 * `all` also deletes the notes of a project that the person cannot open any
 * more, which no list shows.
 */
export async function resetMemoryEntries(options: {
  db: DbClient
  userId: number
  scope: MemoryScopeFilter
}): Promise<number> {
  const { db, userId, scope } = options
  const scopeCondition = scope.kind === 'all'
    ? isMemoryEntryKeptInSpace(scope.spaceId)
    : await buildScopeCondition(db, userId, scope)

  const deleted = await options.db
    .delete(schema.memoryEntries)
    .where(and(
      eq(schema.memoryEntries.userId, options.userId),
      scopeCondition,
    ))
    .returning({ id: schema.memoryEntries.id })

  return deleted.length
}

/**
 * Deletes every entry of the user that only automatic extraction wrote (chat
 * passes, "Update memory now" and backfill all store `extraction`), in every
 * scope of one space. An entry the user or the assistant edited
 * carries the `user` or `tool` origin, and an imported entry keeps `import`
 * even after extraction appended to it, so none of those is touched.
 */
export async function deleteExtractedMemoryEntries(options: {
  db: DbClient
  userId: number
  spaceId: SpaceId
}): Promise<number> {
  const deleted = await options.db
    .delete(schema.memoryEntries)
    .where(and(
      eq(schema.memoryEntries.userId, options.userId),
      eq(schema.memoryEntries.origin, 'extraction'),
      isMemoryEntryKeptInSpace(options.spaceId),
    ))
    .returning({ id: schema.memoryEntries.id })

  return deleted.length
}

const CLOSED_PROJECT_NAME = 'Project you cannot open'

/**
 * The memory of the person in one space. The notes of a project that they
 * cannot open any more are in it, without the name of the project.
 */
export async function buildMemoryExport(options: {
  db: DbClient
  userId: number
  spaceId: SpaceId
}): Promise<MemoryExport> {
  const { db, userId, spaceId } = options

  const [settings] = await db
    .select()
    .from(schema.userSettings)
    .where(eq(schema.userSettings.userId, userId))
    .limit(1)

  const { memoryEntries, projects, projectStates } = schema
  const isOwner = sql`${projects.userId} = ${userId}`
  const projectRows = await db
    .select({
      id: projects.id,
      name: projects.name,
      isOpen: sql<number>`${isOpenProject(projects, userId)}`,
      useAccountMemory: sql<number | null>`case when ${isOwner}
        then ${projects.useAccountMemory}
        else ${projectStates.useAccountMemory} end`,
      memory: sql<string | null>`case when ${isOwner}
        then ${projects.memory} end`,
    })
    .from(projects)
    .leftJoin(projectStates, and(
      eq(projectStates.projectId, projects.id),
      eq(projectStates.userId, userId),
    ))
    .where(and(
      sql`${projects.organizationId} is ${spaceId}`,
      or(
        and(isOwner, sql`trim(coalesce(${projects.memory}, '')) <> ''`),
        sql`exists (
          select 1 from ${memoryEntries}
          where ${memoryEntries.projectId} = ${projects.id}
            and ${memoryEntries.userId} = ${userId}
        )`,
      ),
    ))
    .orderBy(projects.name)

  const rows = await db
    .select()
    .from(memoryEntries)
    .where(and(
      eq(memoryEntries.userId, userId),
      isMemoryEntryKeptInSpace(spaceId),
    ))
  const entries = sortMemoryEntries(rows.map(toMemoryEntryWire))

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    settings: {
      memoryEnabled: settings?.memoryEnabled
        ?? MEMORY_SETTING_DEFAULTS.memoryEnabled,
      chatSearchEnabled: settings?.chatSearchEnabled
        ?? MEMORY_SETTING_DEFAULTS.chatSearchEnabled,
      memoryIncludeSensitive: MEMORY_SETTING_DEFAULTS.memoryIncludeSensitive,
      memoryExtractionEnabled: settings?.memoryExtractionEnabled
        ?? MEMORY_SETTING_DEFAULTS.memoryExtractionEnabled,
      aboutMe: settings?.aboutMe?.trim() || MEMORY_SETTING_DEFAULTS.aboutMe,
      profileMemoryModel: settings?.profileMemoryModel ?? null,
      profileMemoryGateway: settings?.profileMemoryGateway ?? null,
      projectMemoryModel: settings?.projectMemoryModel ?? null,
      projectMemoryGateway: settings?.projectMemoryGateway ?? null,
    },
    projects: projectRows.map((project) => {
      return {
        id: project.id,
        name: project.isOpen ? project.name : CLOSED_PROJECT_NAME,
        useAccountMemory: project.useAccountMemory === null
          ? MEMORY_SETTING_DEFAULTS.useAccountMemory
          : Boolean(project.useAccountMemory),
        legacyMemory: project.memory?.trim() ? project.memory : null,
      }
    }),
    entries,
  }
}
