import { z } from 'zod'
import type { FeatureRole } from '#shared/utils/features/registry'
import { FEATURE_ROLES } from '#shared/utils/features/registry'
import {
  MAX_ACCOUNT_AGE_DAYS,
  MAX_OFFER_LIMIT,
  MIN_OFFER_LIMIT,
} from '#shared/utils/free-access-limits'
import { ORGANIZATION_FEATURE_GROUP_KEYS } from '#shared/utils/organization-features'
import { MAX_ORGANIZATION_STORAGE_GIGABYTES } from '#shared/utils/organization-storage'
import { MAX_ORGANIZATION_SEATS } from '#shared/utils/organizations'
import { SITE_KEY_PROVIDERS } from '#shared/utils/site-keys'
import {
  OFFER_TOOL_KEYS,
  isOfferToolLocked,
} from '#shared/utils/site-offer-tools'
import {
  OPEN_OFFER_SERVICES,
  SITE_OFFER_MODELS_LIMIT,
} from '#shared/utils/site-offers'

export const FEATURE_BASIS_POINTS_TOTAL = 10_000
export const FEATURE_GRANT_REASON_MAX_LENGTH = 200
export const FEATURE_GRANT_MAX_EXPIRY_DAYS = 365
export const ADMIN_USER_SEARCH_MIN_LENGTH = 3
export const ADMIN_USER_SEARCH_LIMIT = 20
export const ADMIN_PAGE_SIZE = 50
export const ADMIN_USERS_PAGE_SIZE = 25
export const ADMIN_USERS_MAX_PAGE = 4000
export const ADMIN_USERS_SEARCH_MAX_LENGTH = 100
export const ADMIN_ORGANIZATIONS_PAGE_SIZE = 25
/** Owners shown for one organization. The number of all is next to them. */
export const ADMIN_ORGANIZATION_OWNERS_LIMIT = 3
export const ADMIN_ORGANIZATION_DETAIL_OWNERS_LIMIT = 20
export const ADMIN_ORGANIZATION_CREATORS_LIMIT = 200

/** Who may create an organization. */
export const ORGANIZATION_CREATION_MODES = [
  'nobody',
  'chosen',
  'everyone',
] as const

export type OrganizationCreationMode
  = typeof ORGANIZATION_CREATION_MODES[number]

/**
 * Roles the admin UI and API may grant or revoke. Admin comes only from
 * `NUXT_ADMIN_EMAILS` in v1 (compliance pre-check C7).
 */
export const ASSIGNABLE_FEATURE_ROLES = ['tester'] as const

export type AssignableFeatureRole = typeof ASSIGNABLE_FEATURE_ROLES[number]

const basisPoints = z.number().int().min(0).max(FEATURE_BASIS_POINTS_TOTAL)

const featureRoleEnum = z.enum(
  FEATURE_ROLES as unknown as [FeatureRole, ...FeatureRole[]],
)

export const featureRulePatchSchema = z.object({
  enabled: z.boolean().optional(),
  rolloutBps: basisPoints.optional(),
  allowRoles: z
    .array(featureRoleEnum)
    .max(FEATURE_ROLES.length)
    .nullable()
    .optional(),
  variants: z
    .array(z.object({
      key: z.string().trim().min(1).max(64),
      weightBps: basisPoints,
    }))
    .max(20)
    .nullable()
    .optional(),
}).strict()

export type FeatureRulePatch = z.infer<typeof featureRulePatchSchema>

export const featureGrantInputSchema = z.object({
  userId: z.number().int().positive(),
  effect: z.enum(['allow', 'deny']),
  variant: z.string().trim().min(1).max(64).nullable().optional(),
  expiresInDays: z
    .number()
    .int()
    .min(1)
    .max(FEATURE_GRANT_MAX_EXPIRY_DAYS)
    .nullable()
    .optional(),
  reason: z
    .string()
    .trim()
    .max(FEATURE_GRANT_REASON_MAX_LENGTH)
    .nullable()
    .optional(),
}).strict()

export type FeatureGrantInput = z.infer<typeof featureGrantInputSchema>

export const userRoleInputSchema = z.object({
  userId: z.number().int().positive(),
  role: z.enum(ASSIGNABLE_FEATURE_ROLES),
}).strict()

export type UserRoleInput = z.infer<typeof userRoleInputSchema>

export const adminUsersListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(ADMIN_USERS_MAX_PAGE).default(1),
  q: z.string().trim().max(ADMIN_USERS_SEARCH_MAX_LENGTH).optional(),
})

export const adminUserUsageQuerySchema = z.object({
  period: z.enum(['30d', 'all']).default('30d'),
})

/** Null goes back to the default number. */
export const adminOrganizationSeatsSchema = z.strictObject({
  seats: z.number().int().min(1).max(MAX_ORGANIZATION_SEATS).nullable(),
})

/** Null goes back to the default in the code. */
export const adminDefaultModelSchema = z.strictObject({
  modelId: z.string().trim().min(1).max(100).nullable(),
})

const offerLimit = z.number().min(MIN_OFFER_LIMIT).max(MAX_OFFER_LIMIT)

const siteOfferFields = {
  personDailyLimit: offerLimit,
  networkDailyLimit: offerLimit,
  siteDailyLimit: offerLimit,
  totalLimit: offerLimit,
  minimumAccountAgeDays: z
    .number()
    .int()
    .min(1)
    .max(MAX_ACCOUNT_AGE_DAYS)
    .nullable(),
  showsBanner: z.boolean(),
  startsOn: z.iso.date().nullable(),
  endsOn: z.iso.date().nullable(),
  items: z
    .array(z.strictObject({
      service: z.enum(OPEN_OFFER_SERVICES),
      model: z.string().trim().min(1).max(200),
    }))
    .min(1)
    .max(SITE_OFFER_MODELS_LIMIT)
    .refine((items) => {
      return new Set(items.map(({ model }) => model)).size === items.length
    }, 'A model repeats.'),
  tools: z
    .record(z.enum(OFFER_TOOL_KEYS), z.boolean())
    .refine((tools) => {
      return !OFFER_TOOL_KEYS.some(key => tools[key] && isOfferToolLocked(key))
    }, 'This tool cannot be turned on yet.'),
}

function isEndAfterStart(
  { endsOn, startsOn }: { endsOn: string | null, startsOn: string | null },
): boolean {
  return !startsOn || !endsOn || startsOn <= endsOn
}

const END_BEFORE_START = 'The last day is before the first one.'

/** What an offer has, except its state: opening it is another request. */
export const adminSiteOfferSchema = z
  .strictObject(siteOfferFields)
  .refine(isEndAfterStart, END_BEFORE_START)

export const adminNewSiteOfferSchema = z
  .strictObject({ provider: z.enum(SITE_KEY_PROVIDERS), ...siteOfferFields })
  .refine(isEndAfterStart, END_BEFORE_START)

export const adminSiteOfferStateSchema = z.strictObject({
  isOpen: z.boolean(),
})

/** Null goes back to the default storage. */
export const adminOrganizationStorageSchema = z.strictObject({
  gigabytes: z
    .number()
    .int()
    .min(1)
    .max(MAX_ORGANIZATION_STORAGE_GIGABYTES)
    .nullable(),
})

export const adminOrganizationFeatureSchema = z.strictObject({
  feature: z.enum(ORGANIZATION_FEATURE_GROUP_KEYS),
  isAllowed: z.boolean(),
})

export const organizationCreationModeSchema = z.strictObject({
  mode: z.enum(ORGANIZATION_CREATION_MODES),
})

export const organizationCreatorSchema = z.strictObject({
  userId: z.number().int().positive(),
})
