import type { StoragePlan } from '#shared/utils/storage-plan'
import type { AdminChangeEntry, AdminChangeSummary } from '~/utils/admin-list'
import { FREE_ACCESS_FEATURE_KEY } from '#shared/utils/site-keys'
import { describeUnknownAdminChange, readAdminRecord } from '~/utils/admin-list'

const MEBIBYTE = 1024 * 1024

export function bytesToMebibytes(bytes: number): number {
  return Math.round((bytes / MEBIBYTE) * 100) / 100
}

export function mebibytesToBytes(mebibytes: number): number {
  return Math.round(mebibytes * MEBIBYTE)
}

export interface StoragePlanFormState {
  tier: 'free' | 'vip'
  storageMb: number
  maxFilesPerMessage: number
  maxMessageFilesMb: number
  fileRetentionDays: number
  imageTransformLimitTotal: number
  isImageTransformUnlimited: boolean
}

export function toStoragePlanForm(plan: StoragePlan): StoragePlanFormState {
  return {
    tier: plan.tier,
    storageMb: bytesToMebibytes(plan.storageBytes),
    maxFilesPerMessage: plan.maxFilesPerMessage,
    maxMessageFilesMb: bytesToMebibytes(plan.maxMessageFilesBytes),
    fileRetentionDays: plan.fileRetentionDays ?? 30,
    imageTransformLimitTotal: plan.imageTransformLimitTotal ?? 0,
    isImageTransformUnlimited: plan.imageTransformLimitTotal === null,
  }
}

export function fromStoragePlanForm(form: StoragePlanFormState): StoragePlan {
  return {
    tier: form.tier,
    storageBytes: mebibytesToBytes(form.storageMb),
    maxFilesPerMessage: form.maxFilesPerMessage,
    maxMessageFilesBytes: mebibytesToBytes(form.maxMessageFilesMb),
    fileRetentionDays: form.tier === 'vip' ? null : form.fileRetentionDays,
    imageTransformLimitTotal: form.isImageTransformUnlimited
      ? null
      : form.imageTransformLimitTotal,
  }
}

const SIGN_IN_METHOD_LABELS: Record<string, string> = {
  credential: 'Password',
  email: 'Password',
  passkey: 'Passkey',
  google: 'Google',
  github: 'GitHub',
  company: 'Company account',
}

export function getSignInMethodLabel(method: string | null): string {
  if (!method) {
    return 'Unknown'
  }

  const key = readCompanyOrganizationId(method) === null
    ? method
    : COMPANY_SIGN_IN_METHOD

  return SIGN_IN_METHOD_LABELS[key] ?? method
}

const MILESTONE_LABELS: Record<string, string> = {
  signup_completed: 'Signed up',
  first_provider_key_added: 'First key added',
  first_send_attempted: 'First send tried',
  first_send_failed: 'First send failed',
  first_chat_message: 'First reply received',
  key_check_failed: 'Key check failed',
}

export function getMilestoneLabel(event: string): string {
  return MILESTONE_LABELS[event]
    ?? event.replace(/[_-]+/g, ' ').replace(/^\w/, (letter) => {
      return letter.toUpperCase()
    })
}

export const ADMIN_USER_VIEW_KEY_PREFIX = 'admin-user:'

export function getAdminUserHistoryKey(userId: number): string {
  return `admin-user-history:${userId}`
}

export function splitEmailForWrap(email: string): {
  local: string
  domain: string
} {
  const atIndex = email.lastIndexOf('@')

  if (atIndex <= 0) {
    return { local: email, domain: '' }
  }

  return {
    local: email.slice(0, atIndex),
    domain: email.slice(atIndex),
  }
}

function readNumber(record: Record<string, unknown>, key: string) {
  const value = record[key]

  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function formatPlanBytes(bytes: number): string {
  const gibibyte = MEBIBYTE * 1024
  const isGibibytes = bytes >= gibibyte
  const value = bytes / (isGibibytes ? gibibyte : MEBIBYTE)
  const rounded = Math.round(value * 100) / 100

  return `${rounded} ${isGibibytes ? 'GB' : 'MB'}`
}

function describeStoragePlan(record: Record<string, unknown>): string {
  const parts: string[] = [record.tier === 'vip' ? 'VIP' : 'Free']
  const storage = readNumber(record, 'storage')
  const files = readNumber(record, 'maxFilesPerMessage')
  const messageBytes = readNumber(record, 'maxMessageFilesBytes')
  const retention = readNumber(record, 'fileRetentionDays')
  const transforms = readNumber(record, 'imageTransformLimitTotal')

  if (storage !== null) {
    parts.push(`${formatPlanBytes(storage)} storage`)
  }

  if (files !== null && messageBytes !== null) {
    parts.push(
      `${files} files and ${formatPlanBytes(messageBytes)} per message`,
    )
  }

  parts.push(retention === null
    ? 'files never expire'
    : `files kept ${retention} days`)
  parts.push(transforms === null
    ? 'unlimited image transforms'
    : `${transforms} image transforms`)

  return parts.join(' · ')
}

function readRole(value: unknown): string | null {
  const role = readAdminRecord(value)?.role

  return typeof role === 'string' ? role : null
}

/** The switch "Free access" of the user panel saves a deny grant. */
function describeGrantChange(
  { action, after, before, flag }: AdminChangeEntry,
): AdminChangeSummary {
  const isSet = action === 'grant.set'
  const isDenied = readAdminRecord(isSet ? after : before)?.effect === 'deny'

  if (flag === FREE_ACCESS_FEATURE_KEY && isDenied) {
    return {
      title: isSet ? 'Free access turned off' : 'Free access turned on',
      details: null,
    }
  }

  return {
    title: isSet ? 'Feature access set' : 'Feature access removed',
    details: flag,
  }
}

export function describeAdminUserChange(
  entry: AdminChangeEntry,
): AdminChangeSummary {
  switch (entry.action) {
    case 'storage-plan.set': {
      const after = readAdminRecord(entry.after)

      return {
        title: 'Storage plan set',
        details: after ? describeStoragePlan(after) : null,
      }
    }
    case 'legal-notice-opt-out.add':
      return { title: 'Legal notice emails turned off', details: null }
    case 'legal-notice-opt-out.remove':
      return { title: 'Legal notice emails turned on', details: null }
    case 'role.set': {
      const role = readRole(entry.after)

      return {
        title: role ? `Role ${role} given` : 'Role given',
        details: null,
      }
    }
    case 'role.revoke': {
      const role = readRole(entry.before)

      return {
        title: role ? `Role ${role} removed` : 'Role removed',
        details: null,
      }
    }
    case 'grant.set':
    case 'grant.revoke':
      return describeGrantChange(entry)
    default:
      return describeUnknownAdminChange(entry)
  }
}
