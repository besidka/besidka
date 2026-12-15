import { describe, expect, it } from 'vitest'
import { STORAGE_PLAN_PRESETS } from '#shared/utils/storage-plan'
import {
  bytesToMebibytes,
  describeAdminUserChange,
  formatAdminChangeTime,
  fromStoragePlanForm,
  getMilestoneLabel,
  getSignInMethodLabel,
  mebibytesToBytes,
  parseAdminUsersPage,
  splitEmailForWrap,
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
    expect(getSignInMethodLabel('email')).toBe('Password')
    expect(getSignInMethodLabel('passkey')).toBe('Passkey')
    expect(getSignInMethodLabel('magic')).toBe('magic')
    expect(getMilestoneLabel('first_chat_message'))
      .toBe('First reply received')
    expect(getMilestoneLabel('some_new_event')).toBe('Some new event')
  })

  it('splits an email at the last @ so it wraps before the domain', () => {
    expect(splitEmailForWrap('jane.doe@example.com')).toEqual({
      local: 'jane.doe',
      domain: '@example.com',
    })
    expect(splitEmailForWrap('no-at-sign')).toEqual({
      local: 'no-at-sign',
      domain: '',
    })
  })

  it('describes plan changes in words instead of JSON', () => {
    expect(describeAdminUserChange({
      action: 'storage-plan.set',
      flag: null,
      before: null,
      after: {
        userId: 15,
        tier: 'vip',
        storage: 200 * 1024 * 1024,
        maxFilesPerMessage: 20,
        maxMessageFilesBytes: 2 * 1024 * 1024 * 1024,
        fileRetentionDays: null,
        imageTransformLimitTotal: 100,
      },
    })).toEqual({
      title: 'Storage plan set',
      details: 'VIP · 200 MB storage · 20 files and 2 GB per message'
        + ' · files never expire · 100 image transforms',
    })
    expect(describeAdminUserChange({
      action: 'storage-plan.set',
      flag: null,
      before: null,
      after: {
        tier: 'free',
        storage: 20 * 1024 * 1024,
        maxFilesPerMessage: 10,
        maxMessageFilesBytes: 1000 * 1024 * 1024,
        fileRetentionDays: 30,
        imageTransformLimitTotal: null,
      },
    }).details).toBe('Free · 20 MB storage · 10 files and 1000 MB per message'
      + ' · files kept 30 days · unlimited image transforms')
  })

  it('describes opt-out, role and unknown changes', () => {
    expect(describeAdminUserChange({
      action: 'legal-notice-opt-out.add',
      flag: null,
      before: null,
      after: { userId: 15, source: 'admin' },
    })).toEqual({ title: 'Legal notice emails turned off', details: null })
    expect(describeAdminUserChange({
      action: 'legal-notice-opt-out.remove',
      flag: null,
      before: { userId: 15, source: 'admin' },
      after: null,
    })).toEqual({ title: 'Legal notice emails turned on', details: null })
    expect(describeAdminUserChange({
      action: 'role.revoke',
      flag: null,
      before: { userId: 15, role: 'tester' },
      after: null,
    }).title).toBe('Role tester removed')
    expect(describeAdminUserChange({
      action: 'feedback.close',
      flag: null,
      before: { status: 'open' },
      after: null,
    })).toEqual({
      title: 'feedback.close',
      details: '{"status":"open"}',
    })
  })

  it('formats change times in UTC with minutes', () => {
    expect(formatAdminChangeTime(Date.UTC(2026, 11, 14, 23, 23, 15) / 1000))
      .toBe('2026-12-14 23:23 UTC')
  })
})
