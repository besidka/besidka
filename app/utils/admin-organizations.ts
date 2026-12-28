import type { AdminChangeEntry, AdminChangeSummary } from '~/utils/admin-list'
import { formatFileSize } from '#shared/utils/files'
import { ORGANIZATION_FEATURE_GROUPS } from '#shared/utils/organization-features'
import { ORGANIZATION_STORAGE_DEFAULT_BYTES } from '#shared/utils/organization-storage'
import { DEFAULT_ORGANIZATION_SEATS } from '#shared/utils/organizations'
import { describeUnknownAdminChange, readAdminRecord } from '~/utils/admin-list'

export const ADMIN_ORGANIZATION_VIEW_KEY_PREFIX = 'admin-organization:'

export function getAdminOrganizationHistoryKey(organizationId: number) {
  return `admin-organization-history:${organizationId}`
}

function describeSeats(value: unknown): string {
  const seats = readAdminRecord(value)?.seats

  return typeof seats === 'number'
    ? String(seats)
    : `the default (${DEFAULT_ORGANIZATION_SEATS})`
}

function describeStorage(value: unknown): string {
  const bytes = readAdminRecord(value)?.bytes

  return typeof bytes === 'number'
    ? formatFileSize(bytes)
    : `the default (${formatFileSize(ORGANIZATION_STORAGE_DEFAULT_BYTES)})`
}

function describeFeature(value: unknown): AdminChangeSummary | null {
  const record = readAdminRecord(value)
  const group = Object.entries(ORGANIZATION_FEATURE_GROUPS).find(([key]) => {
    return key === record?.feature
  })?.[1]

  if (!record || !group) {
    return null
  }

  return {
    title: `${group.title} ${record.isAllowed ? 'allowed' : 'blocked'}`,
    details: null,
  }
}

export function describeAdminOrganizationChange(
  entry: AdminChangeEntry,
): AdminChangeSummary {
  switch (entry.action) {
    case 'organization-seats.set':
      return {
        title: 'Seats changed',
        details: `From ${describeSeats(entry.before)} `
          + `to ${describeSeats(entry.after)}`,
      }
    case 'organization-storage.set':
      return {
        title: 'Storage changed',
        details: `From ${describeStorage(entry.before)} `
          + `to ${describeStorage(entry.after)}`,
      }
    case 'organization-feature.set':
      return describeFeature(entry.after) ?? describeUnknownAdminChange(entry)
    case 'organization.suspend':
      return { title: 'Suspended', details: null }
    case 'organization.restore':
      return { title: 'Restored', details: null }
    default:
      return describeUnknownAdminChange(entry)
  }
}

/** "1 owner, 2 admins, 5 members", without the roles nobody has. */
export function formatMembersByRole(
  counts: { owner: number, admin: number, member: number },
): string {
  const parts = (['owner', 'admin', 'member'] as const)
    .filter(role => counts[role] > 0)
    .map((role) => {
      return `${counts[role]} ${role}${counts[role] === 1 ? '' : 's'}`
    })

  return parts.join(', ') || 'Nobody'
}
