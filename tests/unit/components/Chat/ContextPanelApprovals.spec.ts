import { computed, ref, shallowRef } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  ToolApprovalGrantItem,
} from '../../../../shared/types/tool-approval-grants.d'
import ContextPanelApprovals from '../../../../app/components/Chat/ContextPanelApprovals.vue'

enableAutoUnmount(afterEach)

const mocks = vi.hoisted(() => ({
  grants: [] as ToolApprovalGrantItem[],
  refresh: vi.fn(async () => {}),
  resetChatGrants: vi.fn(async () => {}),
  revokeAlwaysGrant: vi.fn(async () => {}),
}))

const connectorsActive = ref<boolean>(false)

mockNuxtImport('useFeature', () => {
  return () => computed(() => ({
    enabled: connectorsActive.value,
    active: connectorsActive.value,
    variant: null,
  }))
})

mockNuxtImport('useChatToolApprovalGrants', () => {
  return () => {
    const grants = computed(() => mocks.grants)

    return {
      grants,
      hasChatGrants: computed(() => {
        return mocks.grants.some(grant => grant.scope === 'chat')
      }),
      isEnabled: computed(() => true),
      busyKey: shallowRef(''),
      error: shallowRef(null),
      refresh: mocks.refresh,
      resetChatGrants: mocks.resetChatGrants,
      revokeAlwaysGrant: mocks.revokeAlwaysGrant,
    }
  }
})

const CHAT_GRANT: ToolApprovalGrantItem = {
  scope: 'chat',
  connectorId: 'c1',
  connectorTitle: 'Linear',
  toolName: 'update_issue',
}

const ALWAYS_GRANT: ToolApprovalGrantItem = {
  scope: 'always',
  connectorId: 'c1',
  connectorTitle: 'Linear',
  toolName: 'create_issue',
}

describe('Chat/ContextPanelApprovals', () => {
  beforeEach(() => {
    mocks.grants = []
    connectorsActive.value = false
    mocks.refresh.mockClear()
    mocks.resetChatGrants.mockClear()
    mocks.revokeAlwaysGrant.mockClear()
    clearNuxtState('chat-context-open-sections')
  })

  it('renders nothing without grants and refreshes on mount', async () => {
    const wrapper = await mountSuspended(ContextPanelApprovals)

    expect(wrapper.find('[data-testid="chat-context-approvals"]').exists())
      .toBe(false)
    expect(mocks.refresh).toHaveBeenCalled()
  })

  it('starts collapsed with its count and opens from its header',
    async () => {
      mocks.grants = [CHAT_GRANT, ALWAYS_GRANT]

      const wrapper = await mountSuspended(ContextPanelApprovals)
      const toggle = wrapper.get('[data-testid="chat-context-approvals-toggle"]')
      const body = wrapper.get('[data-testid="chat-context-approvals-body"]')

      expect(toggle.element.tagName).toBe('BUTTON')
      expect(toggle.text()).toContain('Approvals')
      expect(toggle.text()).toContain('2')
      expect(toggle.attributes('aria-expanded')).toBe('false')
      expect(toggle.attributes('aria-controls')).toBe(body.attributes('id'))
      expect(body.attributes('style')).toContain('display: none')

      await toggle.trigger('click')

      expect(toggle.attributes('aria-expanded')).toBe('true')
      expect(body.attributes('style') ?? '').not.toContain('display: none')
    })

  it('keeps Reset approvals below the scrolled list', async () => {
    mocks.grants = [CHAT_GRANT, ALWAYS_GRANT]

    const wrapper = await mountSuspended(ContextPanelApprovals)
    const list = wrapper.get('[data-testid="chat-context-approvals-list"]')
    const reset = wrapper.get('[data-testid="chat-context-approvals-reset"]')

    expect(list.attributes('role')).toBe('list')
    expect(list.attributes('tabindex')).toBeUndefined()
    expect(list.attributes('aria-label')).toBe('Approvals')
    expect(list.element.contains(reset.element)).toBe(false)
  })

  it('lists the chat and always grants with their scope', async () => {
    mocks.grants = [CHAT_GRANT, ALWAYS_GRANT]

    const wrapper = await mountSuspended(ContextPanelApprovals)
    const chatRow = wrapper.get('[data-testid="chat-context-approval-chat"]')
    const alwaysRow = wrapper.get(
      '[data-testid="chat-context-approval-always"]',
    )

    expect(chatRow.text()).toContain('update_issue')
    expect(chatRow.text()).toContain('Linear · Allowed in this chat')
    expect(chatRow.find('[data-testid="chat-context-approval-remove"]')
      .exists()).toBe(false)
    expect(alwaysRow.text()).toContain('Linear · Always allowed, in every chat')
  })

  it('resets the chat grants and removes one always grant', async () => {
    mocks.grants = [CHAT_GRANT, ALWAYS_GRANT]

    const wrapper = await mountSuspended(ContextPanelApprovals)

    await wrapper.get('[data-testid="chat-context-approvals-reset"]')
      .trigger('click')
    await wrapper.get('[data-testid="chat-context-approval-remove"]')
      .trigger('click')

    expect(mocks.resetChatGrants).toHaveBeenCalledTimes(1)
    expect(mocks.revokeAlwaysGrant).toHaveBeenCalledWith(ALWAYS_GRANT)
  })

  it('links a Besidka Always allow grant to the Labs permissions',
    async () => {
      mocks.grants = [{
        scope: 'always',
        connectorId: '',
        connectorTitle: 'Besidka',
        toolName: 'list_projects',
        source: 'besidka',
      }]

      const wrapper = await mountSuspended(ContextPanelApprovals)
      const row = wrapper.get('[data-testid="chat-context-approval-always"]')
      const manage = row.get(
        '[data-testid="chat-context-approval-manage-besidka"]',
      )

      expect(row.text()).toContain('Besidka · Always allowed, in every chat')
      expect(manage.attributes('href'))
        .toBe('/profile/labs?panel=besidka-tool-permissions')
      expect(row.find('[data-testid="chat-context-approval-remove"]')
        .exists()).toBe(false)
    })

  it('points Manage at the Connectors page when connectors are on',
    async () => {
      connectorsActive.value = true
      mocks.grants = [{
        scope: 'always',
        connectorId: '',
        connectorTitle: 'Besidka',
        toolName: 'list_projects',
        source: 'besidka',
      }]

      const wrapper = await mountSuspended(ContextPanelApprovals)

      expect(wrapper.get(
        '[data-testid="chat-context-approval-manage-besidka"]',
      ).attributes('href'))
        .toBe('/chats/connectors?panel=besidka-tool-permissions')
    })

  it.each([
    ['google__gmail_search', '/chats/connectors?panel=google-gmail'],
    ['google__calendar_create_event', '/chats/connectors?panel=google-calendar'],
    ['google__drive_rename', '/chats/connectors?panel=google-drive'],
    ['google__drive_create_file', '/chats/connectors?panel=google-drive'],
  ])('links a Google Always allow tool %s to its Google panel with no Remove',
    async (toolName, path) => {
      mocks.grants = [{
        scope: 'always',
        connectorId: '',
        connectorTitle: 'Google',
        toolName,
        source: 'google',
      }]

      const wrapper = await mountSuspended(ContextPanelApprovals)
      const row = wrapper.get('[data-testid="chat-context-approval-always"]')

      expect(row.text()).toContain('Google · Always allowed, in every chat')
      expect(row.get('[data-testid="chat-context-approval-manage-google"]')
        .attributes('href')).toBe(path)
      expect(row.find('[data-testid="chat-context-approval-remove"]')
        .exists()).toBe(false)
      expect(row.find('[data-testid="chat-context-approval-manage-besidka"]')
        .exists()).toBe(false)
    })

  it('keeps a Google chat grant of the same tool as its own row without a '
    + 'link', async () => {
    mocks.grants = [{
      scope: 'chat',
      connectorId: '',
      connectorTitle: 'Google',
      toolName: 'google__gmail_search',
      source: 'google',
    }, {
      scope: 'always',
      connectorId: '',
      connectorTitle: 'Google',
      toolName: 'google__gmail_search',
      source: 'google',
    }]

    const wrapper = await mountSuspended(ContextPanelApprovals)

    expect(wrapper.findAll('li')).toHaveLength(2)
    expect(wrapper.findAll('[data-testid="chat-context-approval-manage-google"]'))
      .toHaveLength(1)
  })

  it('hides Reset when only always grants apply', async () => {
    mocks.grants = [ALWAYS_GRANT]

    const wrapper = await mountSuspended(ContextPanelApprovals)

    expect(wrapper.find('[data-testid="chat-context-approvals-reset"]')
      .exists()).toBe(false)
  })
})
