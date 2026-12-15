import { z } from 'zod'

const MEBIBYTE = 1024 * 1024

export type StoragePlanTier = 'free' | 'vip'

export interface StoragePlan {
  tier: StoragePlanTier
  storageBytes: number
  maxFilesPerMessage: number
  maxMessageFilesBytes: number
  fileRetentionDays: number | null
  imageTransformLimitTotal: number | null
}

/**
 * The two plans the owner sets by hand on the user panel in `/admin/users`.
 * The values mirror the SQL runbook in `docs/files.md`. Plans are free and
 * never sold.
 */
export const STORAGE_PLAN_PRESETS: Record<StoragePlanTier, StoragePlan> = {
  free: {
    tier: 'free',
    storageBytes: 20 * MEBIBYTE,
    maxFilesPerMessage: 10,
    maxMessageFilesBytes: 1000 * MEBIBYTE,
    fileRetentionDays: 30,
    imageTransformLimitTotal: 0,
  },
  vip: {
    tier: 'vip',
    storageBytes: 200 * MEBIBYTE,
    maxFilesPerMessage: 20,
    maxMessageFilesBytes: 2048 * MEBIBYTE,
    fileRetentionDays: null,
    imageTransformLimitTotal: 100,
  },
}

export const STORAGE_PLAN_LIMITS = {
  storageBytesMax: 100 * 1024 * MEBIBYTE,
  maxFilesPerMessageMin: 1,
  maxFilesPerMessageMax: 100,
  maxMessageFilesBytesMin: MEBIBYTE,
  maxMessageFilesBytesMax: 10 * 1024 * MEBIBYTE,
  fileRetentionDaysMin: 1,
  fileRetentionDaysMax: 3650,
  imageTransformLimitMax: 1_000_000,
} as const

export const storagePlanInputSchema = z.object({
  tier: z.enum(['free', 'vip']),
  storageBytes: z
    .number()
    .int()
    .min(0)
    .max(STORAGE_PLAN_LIMITS.storageBytesMax),
  maxFilesPerMessage: z
    .number()
    .int()
    .min(STORAGE_PLAN_LIMITS.maxFilesPerMessageMin)
    .max(STORAGE_PLAN_LIMITS.maxFilesPerMessageMax),
  maxMessageFilesBytes: z
    .number()
    .int()
    .min(STORAGE_PLAN_LIMITS.maxMessageFilesBytesMin)
    .max(STORAGE_PLAN_LIMITS.maxMessageFilesBytesMax),
  fileRetentionDays: z
    .number()
    .int()
    .min(STORAGE_PLAN_LIMITS.fileRetentionDaysMin)
    .max(STORAGE_PLAN_LIMITS.fileRetentionDaysMax)
    .nullable(),
  imageTransformLimitTotal: z
    .number()
    .int()
    .min(0)
    .max(STORAGE_PLAN_LIMITS.imageTransformLimitMax)
    .nullable(),
  expectedUpdatedAt: z.number().int().nullable(),
}).strict().superRefine((plan, context) => {
  if (plan.tier === 'vip' && plan.fileRetentionDays !== null) {
    context.addIssue({
      code: 'custom',
      path: ['fileRetentionDays'],
      message: 'Files on the VIP plan do not expire',
    })
  }

  if (plan.tier === 'free' && plan.fileRetentionDays === null) {
    context.addIssue({
      code: 'custom',
      path: ['fileRetentionDays'],
      message: 'Files on the Free plan need a retention in days',
    })
  }
})

export type StoragePlanInput = z.infer<typeof storagePlanInputSchema>

export function toStoragePlan(input: StoragePlanInput): StoragePlan {
  return {
    tier: input.tier,
    storageBytes: input.storageBytes,
    maxFilesPerMessage: input.maxFilesPerMessage,
    maxMessageFilesBytes: input.maxMessageFilesBytes,
    fileRetentionDays: input.fileRetentionDays,
    imageTransformLimitTotal: input.imageTransformLimitTotal,
  }
}

const FREE_FILE_RETENTION_DAYS = 30

/**
 * The retention a plan gives files, with VIP always meaning "no expiry"
 * and a Free plan without days meaning 30, the same rules as
 * `getEffectiveFilePolicy`.
 */
export function getStoragePlanRetentionDays(
  plan: Pick<StoragePlan, 'tier' | 'fileRetentionDays'>,
): number | null {
  if (plan.tier === 'vip') {
    return null
  }

  return plan.fileRetentionDays ?? FREE_FILE_RETENTION_DAYS
}

/**
 * True when the new plan lets files live longer than the old one: no
 * expiry after an expiry, or more days than before. Only such changes touch
 * existing files; a shorter retention applies to new files only.
 */
export function isStoragePlanRetentionLonger(
  before: Pick<StoragePlan, 'tier' | 'fileRetentionDays'>,
  after: Pick<StoragePlan, 'tier' | 'fileRetentionDays'>,
): boolean {
  const beforeDays = getStoragePlanRetentionDays(before)
  const afterDays = getStoragePlanRetentionDays(after)

  if (afterDays === null) {
    return beforeDays !== null
  }

  if (beforeDays === null) {
    return false
  }

  return afterDays > beforeDays
}

export function isSameStoragePlan(
  left: StoragePlan,
  right: StoragePlan,
): boolean {
  return left.tier === right.tier
    && left.storageBytes === right.storageBytes
    && left.maxFilesPerMessage === right.maxFilesPerMessage
    && left.maxMessageFilesBytes === right.maxMessageFilesBytes
    && left.fileRetentionDays === right.fileRetentionDays
    && left.imageTransformLimitTotal === right.imageTransformLimitTotal
}
