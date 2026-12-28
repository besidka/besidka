import { describe, expect, it } from 'vitest'
import {
  describeAdminOrganizationChange,
  formatMembersByRole,
} from '~/utils/admin-organizations'

function describeChange(action: string, before: unknown, after: unknown) {
  return describeAdminOrganizationChange({
    action, flag: null, before, after,
  })
}

describe('admin organizations utils', () => {
  it('describes every change of an organization', () => {
    expect(describeChange(
      'organization-seats.set', { seats: null }, { seats: 25 },
    )).toEqual({ title: 'Seats changed', details: 'From the default (10) to 25' })
    expect(describeChange(
      'organization-feature.set',
      { feature: 'voice', isAllowed: true },
      { feature: 'voice', isAllowed: false },
    )).toEqual({ title: 'Voice blocked', details: null })
    expect(describeChange(
      'organization-feature.set', null, { feature: 'google', isAllowed: true },
    ).title).toBe('Google allowed')
    expect(describeChange('organization.suspend', null, {}).title)
      .toBe('Suspended')
    expect(describeChange('organization.restore', null, {}).title)
      .toBe('Restored')
  })

  it('shows the raw record of what it does not know', () => {
    expect(describeChange(
      'organization-feature.set', null, { feature: 'gone' },
    )).toEqual({
      title: 'organization-feature.set', details: '{"feature":"gone"}',
    })
  })

  it('still names the switch that dictation, voice chat and read aloud '
    + 'had together', () => {
    expect(describeChange(
      'organization-feature.set',
      null,
      { feature: 'voice', isAllowed: false },
    ).title).toBe('Voice blocked')
  })

  it('counts members by role', () => {
    expect(formatMembersByRole({ owner: 1, admin: 0, member: 5 }))
      .toBe('1 owner, 5 members')
    expect(formatMembersByRole({ owner: 0, admin: 0, member: 0 }))
      .toBe('Nobody')
  })
})
