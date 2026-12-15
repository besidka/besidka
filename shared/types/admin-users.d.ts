import type { StorageBreakdown } from '#shared/types/files.d'
import type { StoragePlan, StoragePlanTier } from '#shared/utils/storage-plan'

export interface AdminUserRole {
  id: number
  role: string
}

export interface AdminUserListRow {
  id: number
  email: string
  name: string
  createdDay: string
  emailVerified: boolean
  tier: StoragePlanTier
  roles: AdminUserRole[]
  isEnvAdmin: boolean
}

export interface AdminUserList {
  page: number
  pageSize: number
  pageCount: number
  total: number
  users: AdminUserListRow[]
}

export type AdminUserSignInMethod = 'credential' | 'google' | 'github'

export interface AdminUserAccount {
  id: number
  email: string
  name: string
  createdDay: string
  lastActiveDay: string | null
  emailVerified: boolean
  lastLoginMethod: string | null
  signInMethods: AdminUserSignInMethod[]
  twoFactorEnabled: boolean
  hasPasskey: boolean
  hasPushSubscription: boolean
  isEnvAdmin: boolean
}

export interface AdminUserConsents {
  termsVersion: string | null
  termsAcceptedDay: string | null
  ageConfirmed: boolean
  sensitiveConsent: 'given' | 'withdrawn' | 'none'
}

export interface AdminUserLegal {
  emailOptOutDay: string | null
  dismissedNoticeIds: string[]
  noticeEmails: Array<{
    noticeId: string
    status: 'sending' | 'sent' | 'failed' | 'skipped'
    day: string | null
  }>
}

export interface AdminUserMilestone {
  event: string
  day: string
}

export interface AdminUserStorage {
  hasRow: boolean
  plan: StoragePlan
  imageTransformUsedTotal: number
  hardMaxStorageBytes: number
  usedBytes: number
  breakdown: StorageBreakdown
  updatedAt: number | null
}

export interface AdminUserGrant {
  id: number
  flag: string
  effect: 'allow' | 'deny'
  variant: string | null
  expiresAt: number | null
  isExpired: boolean
  reason: string | null
}

export interface AdminUserAccess {
  roles: AdminUserRole[]
  grants: AdminUserGrant[]
  optIns: Array<{ flag: string, optedIn: boolean }>
}

export interface AdminUserCounts {
  chats: number
  chatsInProjects: number
  sharedChats: number
  projects: number
  artifacts: number
  artifactShareLinks: number
  documents: number
  skills: number
  connectors: number
  connectorsEnabled: number
  memoryEntries: number
  knowledgeItems: number
  researchJobs: number
  connectedApps: number
  feedback: number
  googleConnected: boolean
  keyProviders: string[]
}

export interface AdminUserDetail {
  account: AdminUserAccount
  consents: AdminUserConsents
  legal: AdminUserLegal
  milestones: AdminUserMilestone[]
  storage: AdminUserStorage
  access: AdminUserAccess
  counts: AdminUserCounts
}

export type AdminUserUsagePeriod = '30d' | 'all'

export interface AdminUserUsage {
  period: AdminUserUsagePeriod
  isCached: boolean
  messages: number
  replies: number
  chatsActive: number
  models: Array<{ model: string, replies: number }>
  cost: { total: number, isEstimated: boolean } | null
  unpricedReplies: number
}
