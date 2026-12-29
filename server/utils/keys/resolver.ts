import type { Tools } from '#shared/types/chats.d'
import type { FreeAccessService } from '#shared/utils/free-access'
import type { KeyUsageFeature } from '#shared/utils/key-usage'
import type { SiteOfferEntry } from '#shared/types/site-offers.d'
import type { OffOfferTools } from '#shared/utils/site-offer-tools'
import type { SiteKeyProviderId } from '#shared/utils/site-keys'
import type { ReadSiteMarks } from '~~/server/utils/site/usage-marks'
import {
  and, eq, gte, inArray, isNotNull, isNull, lte, ne, or, sql,
} from 'drizzle-orm'
import { createError } from 'evlog'
import { NO_OFFER_MODEL } from '#shared/utils/free-access'
import { GOOGLE_BYO_KEY_PROVIDER } from '#shared/utils/google-byo'
import { toUsageDay } from '#shared/utils/key-usage'
import { readHiddenProviders } from '#shared/utils/organization-models'
import { isSiteKeyProvider } from '#shared/utils/site-keys'
import {
  NO_OFF_OFFER_TOOLS,
  listOffOfferTools,
  readOfferTools,
} from '#shared/utils/site-offer-tools'
import * as schema from '~~/server/db/schema'
import {
  createLimitReachedError,
  selectReachedLimit,
} from '~~/server/utils/keys/usage-limit'
import { assertToolsOnSiteKey } from '~~/server/utils/site/free-access-tools'
import { hasLimits } from '~~/server/utils/site/offer-spending'

/**
 * The only place that decides which saved key a request uses, and the only
 * one that decrypts a row of the `keys`, `organization_keys` and `site_keys`
 * tables (BES-758, BES-762, BES-800). See `docs/providers/keys.md`.
 * `tests/unit/server/utils/keys/boundary.spec.ts` fails when another file
 * reads one of the tables without being listed there.
 */

type DbClient = ReturnType<typeof useDb>

export type KeyProviderId = typeof schema.keys.$inferSelect['provider']

/**
 * The Google OAuth client of a user shares the table, but it is not a key
 * that a feature may pick: only `resolveGoogleOAuthClient` reads it.
 */
export type UsableKeyProviderId
  = Exclude<KeyProviderId, typeof GOOGLE_BYO_KEY_PROVIDER>

/** What a key opens. A `gateway` key never stands in for a `model` key. */
export type KeyKind = 'model' | 'gateway' | 'search' | 'checks'

/** Where the request runs: the space of the chat or of the request. */
export type KeySpace
  = | { type: 'personal' }
    | {
      type: 'organization'
      organizationId: number
      /** For managers of the keys: never answers with their own key. */
      isOwnKeyExcluded?: boolean
    }

export interface KeyScope {
  userId: number
  space: KeySpace
  /**
   * Set for work that started earlier and must stay on the keys it started
   * on (BES-793). A provider that is not named here has no key at all.
   */
  ownerByProvider?: Partial<Record<string, KeyOwner['type']>>
  /** What the requests are for, in the usage of the organization. */
  feature?: KeyUsageFeature
  /**
   * For work that costs nothing or that started before: the monthly limit of
   * the member does not stop it (BES-765).
   */
  isLimitSkipped?: boolean
  /** Set by `withHiddenProviders`. */
  isHiddenIncluded?: boolean
  /**
   * The service that the site may pay for when no other key is there. Only
   * `withSiteKeys` sets it (BES-800).
   */
  siteService?: FreeAccessService
  /** Set together with `siteService`, for the daily limits (BES-803). */
  readSiteMarks?: ReadSiteMarks
}

/**
 * Who pays for the use of the key: a person, an organization, or the site. For
 * the site `id` is the offer that the request belongs to.
 */
export interface KeyOwner {
  type: 'user' | 'organization' | 'site'
  id: number
}

/**
 * A key that the request may use. It holds no plain value, so a log or a
 * cache that takes the whole object cannot leak it: `decrypt` gives the value
 * to the one call that needs it.
 */
export interface ResolvedKey {
  provider: UsableKeyProviderId
  kind: KeyKind
  owner: KeyOwner
  /** What the site does not pay for. Only its keys have it. */
  offOfferTools?: OffOfferTools
  decrypt: () => Promise<string>
}

export interface ResolveKeyInput {
  scope: KeyScope
  provider: UsableKeyProviderId
  /**
   * The id that the provider gets. Without it a key of the site is never the
   * answer, except for a search, which has no model.
   */
  modelId?: string
  /** The tools of the request. A key of the site refuses some of them. */
  tools?: Readonly<Tools>
  db?: DbClient
}

const SECONDS_PER_DAY = 24 * 60 * 60

const KEY_KINDS: Record<UsableKeyProviderId, KeyKind> = {
  'openai': 'model',
  'anthropic': 'model',
  'google': 'model',
  'xai': 'model',
  'deepseek': 'model',
  'moonshotai': 'model',
  'qwen': 'model',
  'vercel-gateway': 'gateway',
  'cloudflare-gateway': 'gateway',
  'openrouter': 'gateway',
  'brave': 'search',
  'exa': 'search',
  'typesafe': 'checks',
}

/** The keys that the user saved in their own profile. */
export function personalKeyScope(userId: number | string): KeyScope {
  return {
    userId: typeof userId === 'number' ? userId : Number.parseInt(userId, 10),
    space: { type: 'personal' },
  }
}

/**
 * The keys of the space that a row belongs to: `organizationId` of the chat,
 * the project, the call or the job that the request works on (BES-761).
 */
export function spaceKeyScope(
  userId: number | string,
  organizationId: number | null,
  feature?: KeyUsageFeature,
): KeyScope {
  const scope = personalKeyScope(userId)

  return organizationId === null
    ? scope
    : {
      ...scope,
      space: { type: 'organization', organizationId },
      ...(feature ? { feature } : {}),
    }
}

/** The same keys for another kind of work, which the site does not pay for. */
export function withKeyFeature(
  scope: KeyScope,
  feature: KeyUsageFeature,
): KeyScope {
  const ownScope = scope.siteService
    ? { ...scope, siteService: undefined, readSiteMarks: undefined }
    : scope

  return scope.space.type === 'organization'
    ? { ...ownScope, feature }
    : ownScope
}

/**
 * For reading what costs nothing, such as the list of models of a gateway,
 * and for work that started before the member reached their monthly limit.
 */
export function withoutKeyLimit(scope: KeyScope): KeyScope {
  return scope.space.type === 'organization'
    ? { ...scope, isLimitSkipped: true }
    : scope
}

/**
 * For the answer of work that already runs at a provider, and is paid for,
 * when an admin hides that provider meanwhile (BES-848). Also for telling a
 * hidden key from a missing one. Never for a new request.
 */
export function withHiddenProviders(scope: KeyScope): KeyScope {
  return scope.space.type === 'organization'
    ? { ...scope, isHiddenIncluded: true }
    : scope
}

/**
 * The keys that a longer work started on. It never moves to the key of
 * somebody else: when its key is gone, it gets none (BES-793).
 */
export function pinKeyScope(
  scope: KeyScope,
  ownerByProvider: KeyScope['ownerByProvider'] | null,
): KeyScope {
  return ownerByProvider ? { ...scope, ownerByProvider } : scope
}

function isOwnerInScope(
  { ownerByProvider }: KeyScope,
  provider: string,
  ownerType: KeyOwner['type'],
): boolean {
  return !ownerByProvider || ownerByProvider[provider] === ownerType
}

/** The space that `spaceKeyScope` was made for. */
export function getScopeSpaceId({ space }: KeyScope): number | null {
  return space.type === 'organization' ? space.organizationId : null
}

/** The keys that an organization saved, whatever its members may use. */
export function organizationKeyScope(
  userId: number,
  organizationId: number,
): KeyScope {
  return {
    userId,
    space: { type: 'organization', organizationId, isOwnKeyExcluded: true },
    isLimitSkipped: true,
  }
}

interface SavedKey {
  provider: UsableKeyProviderId
  owner: KeyOwner
  isPaidTierConfirmed: boolean
  /** The monthly limit in USD that this member has reached. */
  reachedLimit?: number
  /** Only for a key of the site. */
  offOfferTools?: OffOfferTools
}

interface SavedKeyWithValue extends SavedKey {
  /** Encrypted. */
  apiKey: string
}

function isUsableProvider(
  provider: string,
): provider is UsableKeyProviderId {
  return Object.hasOwn(KEY_KINDS, provider)
}

async function findPersonalKey(
  db: DbClient,
  userId: number,
  provider: UsableKeyProviderId,
): Promise<SavedKeyWithValue | null> {
  const row = await db.query.keys.findFirst({
    where: { userId, provider },
    columns: { apiKey: true, paidTierConfirmedAt: true },
  })

  return row
    ? {
      provider,
      apiKey: row.apiKey,
      owner: { type: 'user', id: userId },
      isPaidTierConfirmed: Boolean(row.paidTierConfirmedAt),
    }
    : null
}

async function listPersonalKeys(
  db: DbClient,
  userId: number,
  providers?: UsableKeyProviderId[],
): Promise<SavedKey[]> {
  const rows = await db.query.keys.findMany({
    where: {
      userId,
      ...(providers ? { provider: { in: providers } } : {}),
    },
    columns: { provider: true, paidTierConfirmedAt: true },
  })

  return rows.flatMap(({ provider, paidTierConfirmedAt }) => {
    return isUsableProvider(provider)
      ? [{
        provider,
        owner: { type: 'user' as const, id: userId },
        isPaidTierConfirmed: Boolean(paidTierConfirmedAt),
      }]
      : []
  })
}

type OrganizationKeySpace = Extract<KeySpace, { type: 'organization' }>

interface OrganizationKeys {
  keys: SavedKeyWithValue[]
  isOwnKeyAllowed: boolean
  isSiteKeyAllowed: boolean
  /** Here the own key of the member does not count either (BES-848). */
  hiddenProviders: ReadonlySet<string>
}

/**
 * The keys of an organization for one of its members. The membership is part
 * of the same query, so a person who was removed, or whose organization is
 * suspended, gets nothing from that moment, also in work that started before.
 * A provider or gateway that the organization hides has no key either, so
 * nothing runs on it, whatever feature asks. Managers of the keys still see
 * them.
 */
async function readOrganizationKeys(
  db: DbClient,
  scope: KeyScope,
  space: OrganizationKeySpace,
  providers?: UsableKeyProviderId[],
): Promise<OrganizationKeys> {
  const { isHiddenIncluded, isLimitSkipped, userId } = scope
  const { organizationId } = space
  const { organizationKeys, organizationMembers, organizations } = schema
  const rows = await db
    .select({
      allowsMemberKeys: organizations.allowsMemberKeys,
      allowsSiteKeys: organizations.allowsSiteKeys,
      providerRules: organizations.providerRules,
      provider: organizationKeys.provider,
      apiKey: organizationKeys.apiKey,
      paidTierConfirmedAt: organizationKeys.paidTierConfirmedAt,
      reachedLimit: isLimitSkipped
        ? sql<null>`null`
        : selectReachedLimit(organizationId, userId),
    })
    .from(organizationMembers)
    .innerJoin(
      organizations,
      eq(organizations.id, organizationMembers.organizationId),
    )
    .leftJoin(organizationKeys, and(
      eq(organizationKeys.organizationId, organizations.id),
      providers ? inArray(organizationKeys.provider, providers) : undefined,
    ))
    .where(and(
      eq(organizationMembers.organizationId, organizationId),
      eq(organizationMembers.userId, userId),
      isNull(organizations.suspendedAt),
    ))
  const hiddenProviders = space.isOwnKeyExcluded || isHiddenIncluded
    ? new Set<string>()
    : readHiddenProviders(rows[0]?.providerRules)
  const keys = rows.flatMap((row) => {
    const { apiKey, paidTierConfirmedAt, provider, reachedLimit } = row

    return provider && apiKey && !hiddenProviders.has(provider)
      ? [{
        provider,
        apiKey,
        owner: { type: 'organization' as const, id: organizationId },
        isPaidTierConfirmed: Boolean(paidTierConfirmedAt),
        ...(reachedLimit === null ? {} : { reachedLimit }),
      }]
      : []
  })

  return {
    keys,
    hiddenProviders,
    isOwnKeyAllowed: !space.isOwnKeyExcluded
      && rows[0]?.allowsMemberKeys === true,
    isSiteKeyAllowed: !space.isOwnKeyExcluded
      && rows[0]?.allowsSiteKeys === true,
  }
}

/** Open today, in UTC. Read from D1 each time, so a stop counts at once. */
function isOpenOffer(now: Date = new Date()) {
  const { siteOffers } = schema
  const today = toUsageDay(now)

  return and(
    eq(siteOffers.isOpen, true),
    hasLimits(),
    or(isNull(siteOffers.startsOn), lte(siteOffers.startsOn, today)),
    or(isNull(siteOffers.endsOn), gte(siteOffers.endsOn, today)),
  )
}

/**
 * The site pays only for an account with a verified email, and an offer can
 * ask for an account that is some days old (BES-803). Read from D1 with every
 * request, never from the session.
 */
function isOpenForPerson(userId: number, now: Date = new Date()) {
  const { siteOffers, users } = schema
  const createdBefore = sql`${Math.floor(now.getTime() / 1000)}
    - ${siteOffers.minimumAccountAgeDays} * ${SECONDS_PER_DAY}`

  return sql`exists (
    select 1 from ${users}
    where ${users.id} = ${userId}
      and ${users.emailVerified} = 1
      and (
        ${siteOffers.minimumAccountAgeDays} is null
        or ${users.createdAt} <= ${createdBefore}
      )
  )`
}

/**
 * Google allows only the paid tier for people in some countries, and the site
 * does not know where a person is, so an unconfirmed Gemini key pays for
 * nobody.
 */
function isPayingSiteKey() {
  const { siteKeys } = schema

  return or(
    ne(siteKeys.provider, 'google'),
    isNotNull(siteKeys.paidTierConfirmedAt),
  )
}

/**
 * The key of the site for exactly one service and model of an open offer
 * (BES-800). The caller has made sure that no other key is there: a broken own
 * key is never replaced, or the person would not know who pays and where the
 * request goes.
 */
async function findSiteKey(
  db: DbClient,
  scope: KeyScope,
  provider: UsableKeyProviderId,
  modelId: string | undefined,
): Promise<SavedKeyWithValue | null> {
  const { siteService } = scope
  const isSearch = KEY_KINDS[provider] === 'search'

  if (
    !siteService
    || !isSiteKeyProvider(provider)
    || !isOwnerInScope(scope, provider, 'site')
    || isSearch !== (siteService === 'web-search')
    || (!isSearch && !modelId)
  ) {
    return null
  }

  const { siteKeys, siteOfferItems, siteOffers } = schema
  const [row] = await db
    .select({
      apiKey: siteKeys.apiKey,
      paidTierConfirmedAt: siteKeys.paidTierConfirmedAt,
      offerId: siteOfferItems.offerId,
      tools: siteOffers.tools,
    })
    .from(siteOfferItems)
    .innerJoin(siteOffers, eq(siteOffers.id, siteOfferItems.offerId))
    .innerJoin(siteKeys, eq(siteKeys.provider, siteOffers.provider))
    .where(and(
      eq(siteOffers.provider, provider),
      eq(siteOfferItems.service, siteService),
      eq(siteOfferItems.model, isSearch ? NO_OFFER_MODEL : modelId!),
      isOpenOffer(),
      isOpenForPerson(scope.userId),
      isPayingSiteKey(),
    ))
    .orderBy(siteOfferItems.offerId)
    .limit(1)

  return row
    ? {
      provider,
      apiKey: row.apiKey,
      owner: { type: 'site', id: row.offerId },
      isPaidTierConfirmed: Boolean(row.paidTierConfirmedAt),
      offOfferTools: new Set(listOffOfferTools(readOfferTools(row.tools))),
    }
    : null
}

/**
 * What the open offers name, today and later, in the order of the admin. Only
 * for showing people what is free: `findSiteKey` decides about each request.
 */
export async function listOpenOfferEntries(
  db: Pick<DbClient, 'select'>,
  now: Date = new Date(),
): Promise<SiteOfferEntry[]> {
  const { siteKeys, siteOfferItems, siteOffers } = schema

  const rows = await db
    .select({
      offerId: siteOfferItems.offerId,
      provider: siteOffers.provider,
      startsOn: siteOffers.startsOn,
      endsOn: siteOffers.endsOn,
      service: siteOfferItems.service,
      model: siteOfferItems.model,
      tools: siteOffers.tools,
      minimumAccountAgeDays: siteOffers.minimumAccountAgeDays,
      showsBanner: siteOffers.showsBanner,
    })
    .from(siteOfferItems)
    .innerJoin(siteOffers, eq(siteOffers.id, siteOfferItems.offerId))
    .innerJoin(siteKeys, eq(siteKeys.provider, siteOffers.provider))
    .where(and(
      eq(siteOffers.isOpen, true),
      hasLimits(),
      or(isNull(siteOffers.endsOn), gte(siteOffers.endsOn, toUsageDay(now))),
      isPayingSiteKey(),
    ))
    .orderBy(siteOfferItems.offerId, siteOfferItems.id)

  return rows.map(({ showsBanner, tools, ...entry }) => {
    return {
      ...entry,
      showsBanner: showsBanner === true,
      offTools: listOffOfferTools(readOfferTools(tools)),
    }
  })
}

/**
 * Whether the site pays for any model in this organization. Only for the
 * question whether a chat can start there at all: `resolveKey` decides about
 * the model of the request.
 */
export async function hasSiteKeyInSpace(input: {
  scope: KeyScope
  db?: DbClient
}): Promise<boolean> {
  const { db = useDb(), scope } = input
  const { siteService, space } = scope

  if (!siteService || space.type !== 'organization') {
    return false
  }

  const { hiddenProviders, isSiteKeyAllowed } = await readOrganizationKeys(
    db,
    scope,
    space,
    [],
  )

  if (!isSiteKeyAllowed) {
    return false
  }

  const { siteKeys, siteOfferItems, siteOffers } = schema
  const rows = await db
    .selectDistinct({ provider: siteOffers.provider })
    .from(siteOffers)
    .innerJoin(siteOfferItems, eq(siteOfferItems.offerId, siteOffers.id))
    .innerJoin(siteKeys, eq(siteKeys.provider, siteOffers.provider))
    .where(and(
      eq(siteOfferItems.service, siteService),
      isOpenOffer(),
      isOpenForPerson(scope.userId),
      isPayingSiteKey(),
    ))

  return rows.some(({ provider }) => !hiddenProviders.has(provider))
}

function createUnknownSpaceError() {
  return createError({
    message: 'This space has no keys.',
    status: 500,
    why: 'The key resolver does not know this type of space.',
  })
}

/**
 * Whose key counts for one provider. In an organization the member's own key
 * counts only where the organization has none and allows it. The key of the
 * site is the last one, for a scope of `withSiteKeys` alone. A space that the
 * code does not know fails, so no key of another space is used.
 */
async function findKey(
  db: DbClient,
  scope: KeyScope,
  provider: UsableKeyProviderId,
  modelId?: string,
): Promise<SavedKeyWithValue | null> {
  const { space, userId } = scope
  const isOwnKeyInScope = isOwnerInScope(scope, provider, 'user')

  if (space.type === 'personal') {
    const ownKey = isOwnKeyInScope
      ? await findPersonalKey(db, userId, provider)
      : null

    return ownKey ?? await findSiteKey(db, scope, provider, modelId)
  }

  if (space.type !== 'organization') {
    throw createUnknownSpaceError()
  }

  const {
    hiddenProviders,
    isOwnKeyAllowed,
    isSiteKeyAllowed,
    keys,
  } = await readOrganizationKeys(
    db,
    scope,
    space,
    [provider],
  )

  if (keys[0] && isOwnerInScope(scope, provider, 'organization')) {
    return keys[0]
  }

  if (hiddenProviders.has(provider)) {
    return null
  }

  const ownKey = isOwnKeyAllowed && isOwnKeyInScope
    ? await findPersonalKey(db, userId, provider)
    : null

  return ownKey ?? (isSiteKeyAllowed
    ? await findSiteKey(db, scope, provider, modelId)
    : null)
}

/**
 * The same choice as `findKey`, for several providers at once. It leaves the
 * site out, because whether the site pays depends on the model.
 */
async function listKeys(
  db: DbClient,
  scope: KeyScope,
  providers?: UsableKeyProviderId[],
): Promise<SavedKey[]> {
  const { space, userId } = scope

  function isInScope({ owner, provider }: SavedKey): boolean {
    return isOwnerInScope(scope, provider, owner.type)
  }

  if (space.type === 'personal') {
    return (await listPersonalKeys(db, userId, providers)).filter(isInScope)
  }

  if (space.type !== 'organization') {
    throw createUnknownSpaceError()
  }

  const {
    hiddenProviders,
    isOwnKeyAllowed,
    keys: savedKeys,
  } = await readOrganizationKeys(
    db,
    scope,
    space,
    providers,
  )
  const keys = savedKeys.filter(isInScope)

  if (!isOwnKeyAllowed) {
    return keys
  }

  const saved = new Set(keys.map(key => key.provider))
  const own = await listPersonalKeys(db, userId, providers)

  return [
    ...keys,
    ...own.filter((key) => {
      return !saved.has(key.provider)
        && !hiddenProviders.has(key.provider)
        && isInScope(key)
    }),
  ]
}

/**
 * The key that this request uses for the provider, or `null` when none is
 * saved. It answers for exactly the provider that was asked for: a missing
 * model key is never replaced with a gateway key, or the other way round. It
 * throws when the key is of the organization and the member has reached their
 * monthly limit, and when the key is of the site and does not pay for one of
 * the tools.
 */
export async function resolveKey(
  input: ResolveKeyInput,
): Promise<ResolvedKey | null> {
  const { db = useDb(), modelId, provider, scope, tools = [] } = input

  if (!isUsableProvider(provider)) {
    return null
  }

  const key = await findKey(db, scope, provider, modelId)

  if (!key?.apiKey) {
    return null
  }

  if (key.owner.type === 'site') {
    assertToolsOnSiteKey(scope, tools, key.offOfferTools)
  }

  if (key.reachedLimit !== undefined) {
    throw createLimitReachedError(key.reachedLimit)
  }

  const encrypted = key.apiKey

  return {
    provider,
    kind: KEY_KINDS[provider],
    owner: key.owner,
    ...(key.offOfferTools ? { offOfferTools: key.offOfferTools } : {}),
    decrypt: () => useDecryptText(encrypted),
  }
}

export interface KeyPayer {
  type: KeyOwner['type']
  /** What does not work, because the site pays and turned it off. */
  offOfferTools: OffOfferTools
}

/**
 * Who pays for this request, or `null` without a key. It gives no key value
 * and does not throw at a monthly limit, so it suits a message or a check.
 */
export async function findKeyPayer(
  input: Pick<ResolveKeyInput, 'scope' | 'provider' | 'modelId' | 'db'>,
): Promise<KeyPayer | null> {
  const { db = useDb(), modelId, provider, scope } = input
  const key = isUsableProvider(provider)
    ? await findKey(db, scope, provider, modelId)
    : null

  return key
    ? {
      type: key.owner.type,
      offOfferTools: key.offOfferTools ?? NO_OFF_OFFER_TOOLS,
    }
    : null
}

/** The plain key for a caller that uses it at once, or `null`. */
export async function readApiKey(
  input: ResolveKeyInput,
): Promise<string | null> {
  const key = await resolveKey(input)

  return key ? await key.decrypt() : null
}

/**
 * The key of an organization for the work of a person who may not be a member
 * any more, so it asks for no membership. Only the callers that the boundary
 * test names may use it, and only to delete what the organization still has at
 * the provider (BES-794).
 */
export async function readOrganizationKeyToEndWork(input: {
  organizationId: number
  provider: UsableKeyProviderId
  db?: DbClient
}): Promise<string | null> {
  const { db = useDb(), organizationId, provider } = input
  const { organizationKeys } = schema
  const [row] = await db
    .select({ apiKey: organizationKeys.apiKey })
    .from(organizationKeys)
    .where(and(
      eq(organizationKeys.organizationId, organizationId),
      eq(organizationKeys.provider, provider),
    ))
    .limit(1)

  return row ? await useDecryptText(row.apiKey) : null
}

/**
 * The key of the site for its admin page: to ask the provider if it accepts
 * the key, and to show the Account ID of Cloudflare. It asks for no offer, so
 * only the callers that the boundary test names may use this function.
 */
export async function readSiteKeyForAdmin(input: {
  provider: SiteKeyProviderId
  db?: DbClient
}): Promise<string | null> {
  const { db = useDb(), provider } = input
  const { siteKeys } = schema
  const [row] = await db
    .select({ apiKey: siteKeys.apiKey })
    .from(siteKeys)
    .where(eq(siteKeys.provider, provider))
    .limit(1)

  return row ? await useDecryptText(row.apiKey) : null
}

/**
 * The key that ends work which is already running at a provider, or `null`.
 * It asks for no membership: the call or the research of a person who was
 * just removed must stop, or the organization goes on paying for it. Only
 * the two callers that the boundary test names may use it, and only to hang
 * up or cancel. With `ownerType` only a key of this owner counts, because a
 * provider refuses the key of another account.
 */
export async function readApiKeyToEndWork(input: {
  userId: number
  organizationId: number | null
  provider: UsableKeyProviderId
  ownerType?: KeyOwner['type']
  db?: DbClient
}): Promise<string | null> {
  const { db = useDb(), organizationId, ownerType, provider, userId } = input

  if (!isUsableProvider(provider) || ownerType === 'site') {
    return null
  }

  if (organizationId !== null && ownerType !== 'user') {
    const organizationKey = await readOrganizationKeyToEndWork({
      db,
      organizationId,
      provider,
    })

    if (organizationKey !== null) {
      return organizationKey
    }
  }

  if (ownerType === 'organization') {
    return null
  }

  return await readApiKey({ db, provider, scope: personalKeyScope(userId) })
}

export interface AvailableKey {
  provider: UsableKeyProviderId
  kind: KeyKind
  ownerType: KeyOwner['type']
  isPaidTierConfirmed: boolean
  /** The key is there, but `resolveKey` refuses it with this limit in USD. */
  reachedLimit?: number
}

/** The keys that the request may use, without any key value. */
export async function listAvailableKeys(input: {
  scope: KeyScope
  providers?: UsableKeyProviderId[]
  db?: DbClient
}): Promise<AvailableKey[]> {
  const { db = useDb(), providers, scope } = input
  const keys = await listKeys(db, scope, providers)

  return keys.map((key) => {
    const { isPaidTierConfirmed, owner, provider, reachedLimit } = key

    return {
      provider,
      kind: KEY_KINDS[provider],
      ownerType: owner.type,
      isPaidTierConfirmed,
      ...(reachedLimit === undefined ? {} : { reachedLimit }),
    }
  })
}

/**
 * The providers that the request has a key for. `providers` narrows the read
 * to these ones.
 */
export async function listKeyProviders(input: {
  scope: KeyScope
  providers?: UsableKeyProviderId[]
  db?: DbClient
}): Promise<Set<string>> {
  const keys = await listAvailableKeys(input)

  return new Set(keys.map(key => key.provider))
}

/**
 * Whether the Gemini key that the request uses is confirmed to be on a
 * project with billing. The fact belongs to the key, so it is read from the
 * same row that `resolveKey` picks.
 */
export async function isGeminiKeyPaidTier(input: {
  scope: KeyScope
  modelId?: string
  db?: DbClient
}): Promise<boolean> {
  const { db = useDb(), modelId, scope } = input
  const key = await findKey(db, scope, 'google', modelId)

  return key?.isPaidTierConfirmed ?? false
}

/**
 * The user's own Google OAuth client, as stored. It always belongs to the
 * user, never to a space. Only `server/utils/google/byo-client.ts` may call
 * it.
 */
export async function resolveGoogleOAuthClient(input: {
  userId: number
  db: DbClient
}): Promise<Pick<ResolvedKey, 'decrypt'> | null> {
  const row = await input.db.query.keys.findFirst({
    where: { userId: input.userId, provider: GOOGLE_BYO_KEY_PROVIDER },
    columns: { apiKey: true },
  })

  if (!row?.apiKey) {
    return null
  }

  const encrypted = row.apiKey

  return { decrypt: () => useDecryptText(encrypted) }
}
