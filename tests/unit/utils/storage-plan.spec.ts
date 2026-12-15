import { describe, expect, it } from 'vitest'
import {
  STORAGE_PLAN_PRESETS,
  getStoragePlanRetentionDays,
  isSameStoragePlan,
  isStoragePlanRetentionLonger,
  storagePlanInputSchema,
  toStoragePlan,
} from '#shared/utils/storage-plan'

function buildInput(overrides: Record<string, unknown> = {}) {
  return {
    ...STORAGE_PLAN_PRESETS.free,
    expectedUpdatedAt: null,
    ...overrides,
  }
}

describe('storage plan', () => {
  it('accepts both presets as they are', () => {
    expect(storagePlanInputSchema.safeParse(buildInput()).success).toBe(true)
    expect(storagePlanInputSchema.safeParse({
      ...STORAGE_PLAN_PRESETS.vip,
      expectedUpdatedAt: 1_790_000_000,
    }).success).toBe(true)
  })

  it('refuses a VIP plan with a retention and a Free plan without one', () => {
    const vip = storagePlanInputSchema.safeParse({
      ...STORAGE_PLAN_PRESETS.vip,
      fileRetentionDays: 30,
      expectedUpdatedAt: null,
    })
    const free = storagePlanInputSchema.safeParse(buildInput({
      fileRetentionDays: null,
    }))

    expect(vip.success).toBe(false)
    expect(vip.error?.issues[0]?.path).toEqual(['fileRetentionDays'])
    expect(free.success).toBe(false)
    expect(free.error?.issues[0]?.path).toEqual(['fileRetentionDays'])
  })

  it('refuses unknown keys and out of range values', () => {
    expect(storagePlanInputSchema.safeParse(buildInput({
      imageTransformUsedTotal: 0,
    })).success).toBe(false)
    expect(storagePlanInputSchema.safeParse(buildInput({
      maxFilesPerMessage: 0,
    })).success).toBe(false)
    expect(storagePlanInputSchema.safeParse(buildInput({
      storageBytes: -1,
    })).success).toBe(false)
  })

  it('drops the stale check field when it builds the plan', () => {
    expect(toStoragePlan(buildInput({ expectedUpdatedAt: 5 })))
      .toEqual(STORAGE_PLAN_PRESETS.free)
  })

  it('treats VIP as no expiry whatever the stored days say', () => {
    expect(getStoragePlanRetentionDays({
      tier: 'vip',
      fileRetentionDays: 30,
    })).toBeNull()
    expect(getStoragePlanRetentionDays({
      tier: 'free',
      fileRetentionDays: 7,
    })).toBe(7)
  })

  it('calls a retention longer only when files may live longer', () => {
    const free30 = { tier: 'free' as const, fileRetentionDays: 30 }
    const free60 = { tier: 'free' as const, fileRetentionDays: 60 }
    const vip = { tier: 'vip' as const, fileRetentionDays: null }

    expect(isStoragePlanRetentionLonger(free30, free60)).toBe(true)
    expect(isStoragePlanRetentionLonger(free30, vip)).toBe(true)
    expect(isStoragePlanRetentionLonger(free60, free30)).toBe(false)
    expect(isStoragePlanRetentionLonger(vip, free30)).toBe(false)
    expect(isStoragePlanRetentionLonger(vip, vip)).toBe(false)
    expect(isStoragePlanRetentionLonger(free30, free30)).toBe(false)
  })

  it('compares every plan field', () => {
    const plan = STORAGE_PLAN_PRESETS.free

    expect(isSameStoragePlan(plan, { ...plan })).toBe(true)
    expect(isSameStoragePlan(plan, {
      ...plan,
      imageTransformLimitTotal: null,
    })).toBe(false)
    expect(isSameStoragePlan(plan, { ...plan, storageBytes: 1 })).toBe(false)
  })
})
