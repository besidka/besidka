import type { StoragePlan } from '#shared/utils/storage-plan'

const MEBIBYTE = 1024 * 1024

export function parseAdminUsersPage(value: unknown): number {
  const raw = Array.isArray(value) ? value[0] : value

  if (typeof raw !== 'string') {
    return 1
  }

  const page = Number.parseInt(raw, 10)

  return Number.isSafeInteger(page) && page > 0 ? page : 1
}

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
  google: 'Google',
  github: 'GitHub',
}

export function getSignInMethodLabel(method: string | null): string {
  if (!method) {
    return 'Unknown'
  }

  return SIGN_IN_METHOD_LABELS[method] ?? method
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
