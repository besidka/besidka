import { describe, expect, it } from 'vitest'
import { STORAGE_PLAN_PRESETS } from '#shared/utils/storage-plan'
import {
  bytesToMebibytes,
  fromStoragePlanForm,
  getMilestoneLabel,
  getSignInMethodLabel,
  mebibytesToBytes,
  parseAdminUsersPage,
  toStoragePlanForm,
} from '~/utils/admin-users'

describe('admin users utils', () => {
  it('reads the page number from the query and falls back to 1', () => {
    expect(parseAdminUsersPage('3')).toBe(3)
    expect(parseAdminUsersPage(['4', '5'])).toBe(4)
    expect(parseAdminUsersPage(undefined)).toBe(1)
    expect(parseAdminUsersPage('0')).toBe(1)
    expect(parseAdminUsersPage('-2')).toBe(1)
    expect(parseAdminUsersPage('abc')).toBe(1)
  })

  it('converts between bytes and MiB', () => {
    expect(bytesToMebibytes(20 * 1024 * 1024)).toBe(20)
    expect(bytesToMebibytes(1536 * 1024)).toBe(1.5)
    expect(mebibytesToBytes(1.5)).toBe(1536 * 1024)
  })

  it('round trips both presets through the form', () => {
    for (const plan of Object.values(STORAGE_PLAN_PRESETS)) {
      expect(fromStoragePlanForm(toStoragePlanForm(plan))).toEqual(plan)
    }
  })

  it('clears the retention for VIP and keeps unlimited transforms', () => {
    const form = toStoragePlanForm(STORAGE_PLAN_PRESETS.free)

    expect(fromStoragePlanForm({
      ...form,
      tier: 'vip',
      fileRetentionDays: 90,
      isImageTransformUnlimited: true,
    })).toMatchObject({
      tier: 'vip',
      fileRetentionDays: null,
      imageTransformLimitTotal: null,
    })
  })

  it('labels sign-in methods and milestones', () => {
    expect(getSignInMethodLabel('credential')).toBe('Password')
    expect(getSignInMethodLabel('github')).toBe('GitHub')
    expect(getSignInMethodLabel(null)).toBe('Unknown')
    expect(getSignInMethodLabel('passkey')).toBe('passkey')
    expect(getMilestoneLabel('first_chat_message'))
      .toBe('First reply received')
    expect(getMilestoneLabel('some_new_event')).toBe('Some new event')
  })
})
