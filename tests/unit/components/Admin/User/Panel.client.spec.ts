import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { STORAGE_PLAN_PRESETS } from '#shared/utils/storage-plan'
import Panel from '../../../../../app/components/Admin/User/Panel.client.vue'

const mocks = vi.hoisted(() => ({
  lazyFetch: vi.fn(),
}))

mockNuxtImport('useLazyFetch', () => mocks.lazyFetch)

function buildDetail() {
  return {
    account: {
      id: 12,
      email: 'person@example.test',
      name: 'Person',
      createdDay: '2026-11-01',
      lastActiveDay: '2026-12-10',
      emailVerified: true,
      lastLoginMethod: 'google',
      signInMethods: ['google'],
      twoFactorEnabled: false,
      hasPasskey: false,
      hasPushSubscription: false,
      isEnvAdmin: false,
    },
    legal: { emailOptOutDay: null, dismissedNoticeIds: [], noticeEmails: [] },
    consents: {
      termsVersion: '2026-11-a',
      termsAcceptedDay: '2026-11-01',
      ageConfirmed: true,
      sensitiveConsent: 'none',
    },
    milestones: [{ event: 'signup_completed', day: '2026-11-01' }],
    storage: {
      hasRow: false,
      plan: { ...STORAGE_PLAN_PRESETS.free },
      imageTransformUsedTotal: 0,
      hardMaxStorageBytes: 1024 * 1024 * 1024,
      usedBytes: 0,
      breakdown: { categories: [], totalBytes: 0 },
      updatedAt: null,
    },
    access: { roles: [], grants: [], optIns: [] },
    counts: {
      chats: 4,
      chatsInProjects: 1,
      sharedChats: 0,
      projects: 1,
      artifacts: 0,
      artifactShareLinks: 0,
      documents: 0,
      skills: 0,
      connectors: 0,
      connectorsEnabled: 0,
      memoryEntries: 0,
      knowledgeItems: 0,
      researchJobs: 0,
      connectedApps: 0,
      feedback: 0,
      googleConnected: false,
      keyProviders: ['openai'],
    },
  }
}

const USAGE = {
  period: '30d',
  messages: 10,
  replies: 9,
  chatsActive: 2,
  models: [],
  cost: { total: 0.12, isEstimated: false },
  unpricedReplies: 0,
}

function mockFetches(detail: unknown, error: unknown = null) {
  mocks.lazyFetch.mockImplementation((url: string | (() => string)) => {
    const path = typeof url === 'function' ? url() : url

    if (path === '/api/v1/admin/audit') {
      return {
        data: ref({ entries: [] }),
        status: ref('success'),
        error: ref(null),
        refresh: vi.fn(),
      }
    }

    if (path.endsWith('/usage')) {
      return {
        data: ref(USAGE),
        status: ref('success'),
        error: ref(null),
        refresh: vi.fn(),
      }
    }

    return {
      data: ref(detail),
      status: ref(error ? 'error' : 'success'),
      error: ref(error),
      refresh: vi.fn(),
    }
  })
}

describe('AdminUserPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows every section of a loaded account', async () => {
    mockFetches(buildDetail())

    const wrapper = await mountSuspended(Panel, { props: { userId: 12 } })

    expect(wrapper.find('[data-testid="admin-user-header"]').text())
      .toContain('person@example.test')
    expect(wrapper.find('[data-testid="admin-user-storage-plan"]').exists())
      .toBe(true)
    expect(wrapper.find('[data-testid="admin-user-legal"]').exists())
      .toBe(true)
    expect(mocks.lazyFetch.mock.calls[0]?.[0]())
      .toBe('/api/v1/admin/users/12')
  })

  it('says when the account does not exist', async () => {
    mockFetches(null, { statusCode: 404 })

    const wrapper = await mountSuspended(Panel, { props: { userId: 99 } })

    expect(wrapper.find('[data-testid="admin-user-not-found"]').exists())
      .toBe(true)
    expect(wrapper.find('[data-testid="admin-user-error"]').exists())
      .toBe(false)
  })

  it('offers a retry when the account did not load', async () => {
    mockFetches(null, { statusCode: 500 })

    const wrapper = await mountSuspended(Panel, { props: { userId: 12 } })

    expect(wrapper.find('[data-testid="admin-user-error"]').text())
      .toContain('Retry')
  })
})
