import { computed, nextTick, ref } from 'vue'
import {
  mockComponent,
  mockNuxtImport,
  mountSuspended,
} from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatContextItem } from '../../../../shared/types/chat-context.d'
import ChatContextPanel from '../../../../app/components/Chat/ContextPanel.vue'
import { useSidePanel } from '../../../../app/composables/side-panel'
import { useGoogleFilePreview } from '../../../../app/composables/google-file-preview'
import { useArtifactPanel } from '../../../../app/composables/artifacts'

enableAutoUnmount(afterEach)

const CHAT_SLUG = '01ARZ3NDEKTSV4RRFFQ69G5FAV'

const routeSlug = ref<string>(CHAT_SLUG)
const data = ref<Record<string, any> | null>(null)
const error = ref<unknown>(null)
const refresh = vi.fn()
const layout = ref<'docked' | 'overlay' | 'sheet'>('docked')
const isShareModalOpen = ref<boolean>(false)
const isBranching = ref<boolean>(false)
const sharedBranchTarget = ref<{ slug: string, allowBranch: boolean } | null>(
  null,
)
const memoryExclusionSavingSlug = ref<string | null>(null)
const openShareModal = vi.fn()
const branchOwnedChat = vi.fn()
const branchSharedChat = vi.fn()
const setChatMemoryExcluded = vi.fn()
const memoryOverride = ref<boolean | null>(null)
const pinSavingSlug = ref<string | null>(null)
const toggleChatPin = vi.fn()
const artifactsActive = ref<boolean>(false)
const isCopyingDebugInfo = ref<boolean>(false)
const debugInfoCopied = ref<boolean>(false)
const debugInfoFallback = ref<string>('')
const copyDebugInfo = vi.fn()
const clearFallbackReport = vi.fn()
const isStandalone = ref<boolean>(false)
const urlCopied = ref<boolean>(false)
const copyUrl = vi.fn()
const feedbackActive = ref<boolean>(false)
const openFeedback = vi.fn()

mockNuxtImport('useFeature', () => {
  return (key: string) => computed(() => {
    const active = key === 'feedback'
      ? feedbackActive.value
      : artifactsActive.value

    return {
      enabled: active,
      active,
      variant: null,
    }
  })
})

mockNuxtImport('useFeedbackModal', () => {
  return () => ({ open: openFeedback })
})

mockNuxtImport('useChatRoute', () => {
  return () => ({ routeSlug })
})

mockNuxtImport('useChatContext', () => {
  return () => ({ data, error, refresh })
})

mockNuxtImport('useChatToolApprovalGrants', () => {
  return () => ({
    grants: computed(() => []),
    hasChatGrants: computed(() => false),
    isEnabled: computed(() => false),
    busyKey: ref(''),
    error: ref(null),
    refresh: async () => {},
    resetChatGrants: async () => {},
    revokeAlwaysGrant: async () => {},
  })
})

mockNuxtImport('useSidePanelLayout', () => {
  return () => layout
})

mockNuxtImport('useChatShare', () => {
  return () => ({
    openShareModal,
    branchOwnedChat,
    branchSharedChat,
    sharedBranchTarget,
    isBranching,
    isModalOpen: isShareModalOpen,
  })
})

mockNuxtImport('useStandaloneDisplay', () => {
  return () => ({ isStandalone })
})

mockNuxtImport('useCurrentUrlCopy', () => {
  return () => ({ copied: urlCopied, copyUrl })
})

mockNuxtImport('useChatDebugInfo', () => {
  return () => ({
    isCopying: isCopyingDebugInfo,
    copied: debugInfoCopied,
    fallbackReport: debugInfoFallback,
    copyDebugInfo,
    clearFallbackReport,
  })
})

mockNuxtImport('useChatPin', () => {
  return () => ({ savingSlug: pinSavingSlug, toggleChatPin })
})

mockNuxtImport('useChatMemoryExclusion', () => {
  return () => ({
    savingSlug: memoryExclusionSavingSlug,
    isChatMemoryExcluded: (_slug: string, fallback = false) => {
      return memoryOverride.value ?? fallback
    },
    setChatMemoryExcluded,
  })
})

mockComponent('ChatImagePreview', () => {
  return {
    props: ['src', 'downloadUrl', 'alt', 'filename', 'open'],
    emits: ['update:open'],
    template: `
      <div
        data-testid="chat-context-image-preview"
        :data-src="src"
        :data-download-url="downloadUrl"
        :data-filename="filename"
        :data-open="String(open)"
      />
    `,
  }
})

const stubs = {
  UiSidePanelSkeleton: {
    template: '<div data-testid="chat-context-skeleton" />',
  },
}

function item(overrides: Partial<ChatContextItem> = {}): ChatContextItem {
  return {
    id: 'file:/files/key-1',
    sectionId: 'uploaded-files',
    kind: 'file',
    title: 'report.pdf',
    messageId: 'message-1',
    meta: { url: '/files/key-1', mediaType: 'application/pdf' },
    ...overrides,
  }
}

function ownedData(overrides: Record<string, unknown> = {}) {
  return {
    kind: 'owned',
    chat: {
      id: 'chat-id-1',
      slug: CHAT_SLUG,
      title: 'Roadmap',
      pinnedAt: null,
      project: null,
      memoryExcluded: false,
      share: { active: false },
      cost: null,
      models: [],
    },
    outputs: [],
    inputs: [],
    used: [],
    counts: { outputs: 0, inputs: 0, used: 0 },
    kindCounts: {},
    truncated: false,
    ...overrides,
  }
}

function sharedData(overrides: Record<string, unknown> = {}) {
  return {
    kind: 'shared',
    chat: {
      slug: 'share-slug',
      title: 'Shared chat',
      cost: null,
      models: [],
      allowBranch: true,
    },
    outputs: [],
    inputs: [],
    used: [],
    counts: { outputs: 0, inputs: 0, used: 0 },
    kindCounts: {},
    truncated: false,
    ...overrides,
  }
}

function mountPanel() {
  return mountSuspended(ChatContextPanel, { global: { stubs } })
}

function testId(id: string) {
  return `[data-testid="${id}"]`
}

describe('Chat/ContextPanel', () => {
  beforeEach(() => {
    routeSlug.value = CHAT_SLUG
    data.value = null
    error.value = null
    layout.value = 'docked'
    isShareModalOpen.value = false
    isBranching.value = false
    sharedBranchTarget.value = null
    memoryExclusionSavingSlug.value = null
    memoryOverride.value = null
    pinSavingSlug.value = null
    artifactsActive.value = false
    refresh.mockReset()
    openShareModal.mockReset()
    branchOwnedChat.mockReset()
    branchSharedChat.mockReset()
    setChatMemoryExcluded.mockReset()
    setChatMemoryExcluded.mockResolvedValue(true)
    toggleChatPin.mockReset()
    toggleChatPin.mockResolvedValue(true)
    isCopyingDebugInfo.value = false
    debugInfoCopied.value = false
    debugInfoFallback.value = ''
    copyDebugInfo.mockReset()
    clearFallbackReport.mockReset()
    isStandalone.value = false
    urlCopied.value = false
    copyUrl.mockReset()
    copyDebugInfo.mockResolvedValue(true)
    clearNuxtState('chat-context-open-sections')
    useSidePanel().close()
    document.body.innerHTML = ''
  })

  afterEach(() => {
    useSidePanel().close()
    document.body.innerHTML = ''
  })

  describe('states', () => {
    it('shows the skeleton while the context loads', async () => {
      const wrapper = await mountPanel()

      expect(wrapper.find(testId('chat-context-skeleton')).exists())
        .toBe(true)
      expect(wrapper.find(testId('chat-context-header')).exists())
        .toBe(false)
      expect(wrapper.find(testId('chat-context-error')).exists())
        .toBe(false)
    })

    it('shows an error with a retry that refreshes', async () => {
      error.value = { message: 'Chat not found.', status: 404 }

      const wrapper = await mountPanel()

      expect(wrapper.find(testId('chat-context-skeleton')).exists())
        .toBe(false)
      expect(wrapper.get(testId('chat-context-error')).text())
        .toContain('Couldn\'t load this chat\'s context')

      await wrapper.get(testId('chat-context-retry')).trigger('click')

      expect(refresh).toHaveBeenCalledOnce()
    })

    it('keeps showing loaded data when a refresh fails', async () => {
      data.value = ownedData()
      error.value = { message: 'offline' }

      const wrapper = await mountPanel()

      expect(wrapper.find(testId('chat-context-error')).exists()).toBe(false)
      expect(wrapper.find(testId('chat-context-header')).exists()).toBe(true)
    })

    it('says what a chat that holds Google data restricts', async () => {
      useState('chat-google-data:holds-by-slug').value = { [CHAT_SLUG]: true }
      data.value = ownedData()

      const wrapper = await mountPanel()

      expect(wrapper.get(testId('chat-context-google-data')).text())
        .toContain('This chat holds content from Google')
      useState('chat-google-data:holds-by-slug').value = {}
    })

    it('shows no Google note for an ordinary chat', async () => {
      useState('chat-google-data:holds-by-slug').value = {}
      data.value = ownedData()

      const wrapper = await mountPanel()

      expect(wrapper.find(testId('chat-context-google-data')).exists())
        .toBe(false)
    })

    it('says so when the chat has nothing yet', async () => {
      data.value = ownedData()

      const wrapper = await mountPanel()

      expect(wrapper.get(testId('chat-context-empty')).text())
        .toContain('Nothing here yet')
      expect(wrapper.find(testId('chat-context-section-outputs')).exists())
        .toBe(false)
    })

    it('shows only the sections that have items', async () => {
      data.value = ownedData({
        outputs: [
          item({
            id: 'research:m1',
            sectionId: 'research-reports',
            kind: 'research',
            title: 'Research report',
            meta: {},
          }),
        ],
        used: [
          item({
            id: 'memory:call-1',
            sectionId: 'memory',
            kind: 'memory',
            title: 'Likes cats',
            meta: { action: 'Saved' },
          }),
        ],
      })

      const wrapper = await mountPanel()

      expect(wrapper.find(testId('chat-context-empty')).exists()).toBe(false)
      expect(wrapper.find(testId('chat-context-section-outputs')).exists())
        .toBe(true)
      expect(wrapper.find(testId('chat-context-section-inputs')).exists())
        .toBe(false)
      expect(wrapper.find(testId('chat-context-section-used')).exists())
        .toBe(true)
    })

    it('labels each section with its item count', async () => {
      data.value = ownedData({
        inputs: [
          item(),
          item({ id: 'file:/files/key-2', title: 'notes.txt' }),
        ],
        counts: { outputs: 0, inputs: 2, used: 0 },
      })

      const wrapper = await mountPanel()
      const section = wrapper.get(testId('chat-context-section-inputs'))

      expect(section.get('h4').text()).toContain('Inputs')
      expect(section.get('h4').text()).toContain('2')
      expect(section.findAll('li')).toHaveLength(2)
      expect(section.find(testId('chat-context-section-inputs-capped')).exists())
        .toBe(false)
    })

    it('shows the full total and a capped note when items were cut', async () => {
      data.value = ownedData({
        inputs: [item()],
        counts: { outputs: 0, inputs: 230, used: 0 },
      })

      const wrapper = await mountPanel()
      const section = wrapper.get(testId('chat-context-section-inputs'))

      expect(section.get('h4').text()).toContain('230')
      expect(section.get(testId('chat-context-section-inputs-capped')).text())
        .toBe('Showing the latest 1.')
    })

    it('notes when only the latest messages were read', async () => {
      data.value = ownedData({ truncated: true })

      const wrapper = await mountPanel()

      expect(wrapper.get(testId('chat-context-truncated')).text())
        .toContain('latest 1,000 messages')
    })

    it('does not show the truncation note for a complete read', async () => {
      data.value = ownedData({ truncated: false })

      const wrapper = await mountPanel()

      expect(wrapper.find(testId('chat-context-truncated')).exists())
        .toBe(false)
    })
  })

  describe('owned chat header', () => {
    it('shows the title, with a fallback for an untitled chat', async () => {
      data.value = ownedData()

      const wrapper = await mountPanel()

      expect(wrapper.get(testId('chat-context-title')).text())
        .toBe('Roadmap')

      data.value = ownedData({
        chat: { ...ownedData().chat, title: '' },
      })
      await nextTick()

      expect(wrapper.get(testId('chat-context-title')).text())
        .toBe('Untitled chat')
    })

    it('links the project, shows the cost and the shared badge', async () => {
      data.value = ownedData({
        chat: {
          ...ownedData().chat,
          project: { id: 'project-1', name: 'Vaimo' },
          cost: { amount: 0.0312, isEstimated: true },
          share: { active: true, url: '/shared/x' },
        },
      })

      const wrapper = await mountPanel()
      const project = wrapper.get(testId('chat-context-project'))

      expect(project.text()).toContain('Vaimo')
      expect(project.attributes('href')).toBe('/chats/projects/project-1')
      expect(wrapper.get(testId('chat-context-cost')).text())
        .toBe('~$0.0312')
      expect(wrapper.get(testId('chat-context-cost')).attributes('data-tooltip'))
        .toBe('Chat total, partly estimated')
      expect(wrapper.find(testId('chat-context-shared')).exists()).toBe(true)
    })

    it('shows an exact cost without a tilde', async () => {
      data.value = ownedData({
        chat: {
          ...ownedData().chat,
          cost: { amount: 0.5, isEstimated: false },
        },
      })

      const wrapper = await mountPanel()

      expect(wrapper.get(testId('chat-context-cost')).text()).toBe('$0.50')
      expect(wrapper.get(testId('chat-context-cost')).attributes('data-tooltip'))
        .toBe('Chat total')
    })

    it('shows what reading aloud cost as its own badge', async () => {
      data.value = ownedData({
        chat: {
          ...ownedData().chat,
          cost: { amount: 0.55, isEstimated: true },
          readAloud: { amount: 0.03, seconds: 62 },
        },
      })

      const wrapper = await mountPanel()
      const badge = wrapper.get(testId('chat-context-read-aloud-cost'))

      expect(badge.text()).toBe('~$0.03')
      expect(badge.attributes('data-tooltip')).toBe(
        'Read aloud, 1 min 2 s. Included in the chat total, estimated',
      )
    })

    it('shows what voice chats cost as their own badge', async () => {
      data.value = ownedData({
        chat: {
          ...ownedData().chat,
          cost: { amount: 0.55, isEstimated: true },
          voiceChat: { amount: 0.05, seconds: 62 },
        },
      })

      const wrapper = await mountPanel()
      const badge = wrapper.get(testId('chat-context-voice-chat-cost'))

      expect(badge.text()).toBe('~$0.05')
      expect(badge.attributes('data-tooltip')).toBe(
        'Voice chat, 1 min 2 s. Included in the chat total, estimated',
      )
    })

    it('shows no badges for a plain chat', async () => {
      data.value = ownedData()

      const wrapper = await mountPanel()

      expect(wrapper.find(testId('chat-context-project')).exists())
        .toBe(false)
      expect(wrapper.find(testId('chat-context-cost')).exists()).toBe(false)
      expect(wrapper.find(testId('chat-context-shared')).exists()).toBe(false)
      expect(wrapper.find(testId('chat-context-memory-excluded')).exists())
        .toBe(false)
    })

    it('shows the memory-excluded badge', async () => {
      data.value = ownedData({
        chat: { ...ownedData().chat, memoryExcluded: true },
      })

      const wrapper = await mountPanel()

      expect(wrapper.get(testId('chat-context-memory-excluded')).text())
        .toContain('Not used for memory')
    })

    it('offers Branch, Share and the memory toggle', async () => {
      data.value = ownedData()

      const wrapper = await mountPanel()

      expect(wrapper.get(testId('chat-context-branch')).text())
        .toContain('Branch')
      expect(wrapper.get(testId('chat-context-share')).text())
        .toContain('Share')
      expect(wrapper.get(testId('chat-context-memory-exclusion')).text())
        .toContain('Exclude from memory')
    })

    it('opens the share modal for the route chat', async () => {
      data.value = ownedData()

      const wrapper = await mountPanel()

      await wrapper.get(testId('chat-context-share')).trigger('click')

      expect(openShareModal).toHaveBeenCalledWith(CHAT_SLUG)
    })

    it('branches the owned chat', async () => {
      data.value = ownedData()

      const wrapper = await mountPanel()

      await wrapper.get(testId('chat-context-branch')).trigger('click')

      expect(branchOwnedChat).toHaveBeenCalledWith(CHAT_SLUG)
      expect(branchSharedChat).not.toHaveBeenCalled()
    })

    it('disables Branch while a branch is being created', async () => {
      isBranching.value = true
      data.value = ownedData()

      const wrapper = await mountPanel()

      expect(wrapper.get(testId('chat-context-branch'))
        .attributes('disabled')).toBeDefined()
    })

    it('offers Pin for an unpinned chat and pins it on click', async () => {
      data.value = ownedData()

      const wrapper = await mountPanel()
      const pin = wrapper.get(testId('chat-context-pin'))

      expect(pin.text()).toBe('Pin')
      expect(pin.html()).toContain('lucide:pin')
      expect(pin.html()).not.toContain('lucide:pin-off')

      await pin.trigger('click')

      expect(toggleChatPin).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'chat-id-1',
          slug: CHAT_SLUG,
          pinnedAt: null,
        }),
      )
    })

    it('offers Unpin with the pin-off icon for a pinned chat', async () => {
      data.value = ownedData({
        chat: {
          ...ownedData().chat,
          pinnedAt: '2026-11-10T10:00:00.000Z',
        },
      })

      const wrapper = await mountPanel()
      const pin = wrapper.get(testId('chat-context-pin'))

      expect(pin.text()).toBe('Unpin')
      expect(pin.html()).toContain('lucide:pin-off')

      await pin.trigger('click')

      expect(toggleChatPin).toHaveBeenCalledWith(
        expect.objectContaining({ pinnedAt: '2026-11-10T10:00:00.000Z' }),
      )
    })

    it('disables Pin while the pin request is saving', async () => {
      pinSavingSlug.value = CHAT_SLUG
      data.value = ownedData()

      const wrapper = await mountPanel()

      expect(wrapper.get(testId('chat-context-pin'))
        .attributes('disabled')).toBeDefined()
    })

    it('offers Send feedback with a touch area when the flag is on',
      async () => {
        data.value = ownedData()
        feedbackActive.value = true

        const wrapper = await mountPanel()
        const button = wrapper.get(testId('chat-context-feedback'))

        expect(button.text()).toContain('Send feedback')
        expect(button.classes()).toContain('hitslop')

        await button.trigger('click')

        expect(openFeedback).toHaveBeenCalledWith({ channel: 'chat-panel' })
        feedbackActive.value = false
      })

    it('hides Send feedback while the flag is closed', async () => {
      data.value = ownedData()

      const wrapper = await mountPanel()

      expect(wrapper.find(testId('chat-context-feedback')).exists())
        .toBe(false)
    })

    it('copies the debug info of the owned chat on click', async () => {
      data.value = ownedData()

      const wrapper = await mountPanel()
      const button = wrapper.get(testId('chat-context-debug-info'))

      expect(button.text()).toContain('Copy debug info')

      await button.trigger('click')

      expect(copyDebugInfo).toHaveBeenCalledWith(CHAT_SLUG)
    })

    it('confirms the copy and disables the action while copying',
      async () => {
        data.value = ownedData()
        debugInfoCopied.value = true
        isCopyingDebugInfo.value = true

        const wrapper = await mountPanel()
        const button = wrapper.get(testId('chat-context-debug-info'))

        expect(button.text()).toContain('Copied')
        expect(button.attributes('disabled')).toBeDefined()
      })

    it('shows the report to select when copying did not work', async () => {
      data.value = ownedData()
      debugInfoFallback.value = 'Besidka debug info'

      const wrapper = await mountPanel()

      expect(wrapper.get(testId('chat-context-debug-info-fallback'))
        .element.value).toBe('Besidka debug info')
    })

    it('offers Copy URL only in an installed PWA', async () => {
      data.value = ownedData()

      const browserTab = await mountPanel()

      expect(browserTab.find(testId('chat-context-copy-url')).exists())
        .toBe(false)

      isStandalone.value = true

      const installed = await mountPanel()

      await installed.get(testId('chat-context-copy-url')).trigger('click')

      expect(copyUrl).toHaveBeenCalled()
    })

    it('hides the fallback report on request', async () => {
      data.value = ownedData()
      debugInfoFallback.value = 'Besidka debug info'

      const wrapper = await mountPanel()

      await wrapper.get(testId('chat-context-debug-info-hide'))
        .trigger('click')

      expect(clearFallbackReport).toHaveBeenCalled()
    })

    it('clears the fallback report when the chat changes', async () => {
      data.value = ownedData()

      await mountPanel()
      routeSlug.value = '01ARZ3NDEKTSV4RRFFQ69G5FAW'
      await nextTick()

      expect(clearFallbackReport).toHaveBeenCalled()
    })

    it('hides the fallback when there is nothing to show', async () => {
      data.value = ownedData()

      const wrapper = await mountPanel()

      expect(wrapper.find(testId('chat-context-debug-info-fallback')).exists())
        .toBe(false)
    })

    it('offers no debug info on a shared chat', async () => {
      data.value = sharedData()

      const wrapper = await mountPanel()

      expect(wrapper.find(testId('chat-context-debug-info')).exists())
        .toBe(false)
    })

    it('offers to exclude an included chat from memory', async () => {
      data.value = ownedData()

      const wrapper = await mountPanel()
      const toggle = wrapper.get(testId('chat-context-memory-exclusion'))

      expect(toggle.attributes('data-tooltip')).toContain(
        'Don\'t use this chat for memory',
      )

      await toggle.trigger('click')

      expect(setChatMemoryExcluded).toHaveBeenCalledWith(CHAT_SLUG, true)
    })

    it('offers to use an excluded chat for memory again', async () => {
      data.value = ownedData({
        chat: { ...ownedData().chat, memoryExcluded: true },
      })

      const wrapper = await mountPanel()
      const toggle = wrapper.get(testId('chat-context-memory-exclusion'))

      expect(toggle.text()).toContain('Use memory')
      expect(toggle.attributes('data-tooltip')).toBe(
        'Learns from this chat and finds it in chat search.',
      )

      await toggle.trigger('click')

      expect(setChatMemoryExcluded).toHaveBeenCalledWith(CHAT_SLUG, false)
    })

    it('follows a local memory exclusion over the loaded value', async () => {
      memoryOverride.value = true
      data.value = ownedData()

      const wrapper = await mountPanel()

      expect(wrapper.find(testId('chat-context-memory-excluded')).exists())
        .toBe(true)
      expect(wrapper.get(testId('chat-context-memory-exclusion')).text())
        .toContain('Use memory')
    })

    it('disables the memory toggle while it saves', async () => {
      memoryExclusionSavingSlug.value = CHAT_SLUG
      data.value = ownedData()

      const wrapper = await mountPanel()

      expect(wrapper.get(testId('chat-context-memory-exclusion'))
        .attributes('disabled')).toBeDefined()
    })

    it('refreshes when the share modal closes', async () => {
      data.value = ownedData()

      await mountPanel()

      isShareModalOpen.value = true
      await nextTick()

      expect(refresh).not.toHaveBeenCalled()

      isShareModalOpen.value = false
      await nextTick()

      expect(refresh).toHaveBeenCalledOnce()
    })
  })

  describe('shared chat header', () => {
    it('shows Branch only when the share allows it', async () => {
      routeSlug.value = 'share-slug'
      sharedBranchTarget.value = { slug: 'share-slug', allowBranch: true }
      data.value = sharedData()

      const wrapper = await mountPanel()

      expect(wrapper.find(testId('chat-context-branch')).exists()).toBe(true)

      await wrapper.get(testId('chat-context-branch')).trigger('click')

      expect(branchSharedChat).toHaveBeenCalledWith('share-slug')
      expect(branchOwnedChat).not.toHaveBeenCalled()
    })

    it('never shows Share or the memory controls', async () => {
      routeSlug.value = 'share-slug'
      sharedBranchTarget.value = { slug: 'share-slug', allowBranch: true }
      data.value = sharedData()

      const wrapper = await mountPanel()

      expect(wrapper.find(testId('chat-context-share')).exists()).toBe(false)
      expect(wrapper.find(testId('chat-context-pin')).exists()).toBe(false)
      expect(wrapper.find(testId('chat-context-memory-exclusion')).exists())
        .toBe(false)
      expect(wrapper.find(testId('chat-context-project')).exists())
        .toBe(false)
      expect(wrapper.find(testId('chat-context-shared')).exists()).toBe(false)
    })

    it('hides Branch when the share does not allow it', async () => {
      routeSlug.value = 'share-slug'
      sharedBranchTarget.value = { slug: 'share-slug', allowBranch: true }
      data.value = sharedData({
        chat: { ...sharedData().chat, allowBranch: false },
      })

      const wrapper = await mountPanel()

      expect(wrapper.find(testId('chat-context-branch')).exists())
        .toBe(false)
    })

    it('hides Branch when the page reports it cannot branch', async () => {
      routeSlug.value = 'share-slug'
      sharedBranchTarget.value = { slug: 'share-slug', allowBranch: false }
      data.value = sharedData()

      const wrapper = await mountPanel()

      expect(wrapper.find(testId('chat-context-branch')).exists())
        .toBe(false)
    })

    it('hides Branch while the branch target is another chat or missing',
      async () => {
        routeSlug.value = 'share-slug'
        data.value = sharedData()

        const wrapper = await mountPanel()

        expect(wrapper.find(testId('chat-context-branch')).exists())
          .toBe(false)

        sharedBranchTarget.value = { slug: 'other', allowBranch: true }
        await nextTick()

        expect(wrapper.find(testId('chat-context-branch')).exists())
          .toBe(false)
      })

    it('shows the cost when the share exposes metadata', async () => {
      routeSlug.value = 'share-slug'
      data.value = sharedData({
        chat: {
          ...sharedData().chat,
          cost: { amount: 0.02, isEstimated: false },
        },
      })

      const wrapper = await mountPanel()

      expect(wrapper.get(testId('chat-context-cost')).text()).toBe('$0.02')
    })
  })

  describe('collapsible sections', () => {
    function manyItems(count: number) {
      return Array.from({ length: count }, (_value, index) => {
        return item({
          id: `file:/files/key-${index}`,
          title: `file-${index}.txt`,
        })
      })
    }

    function toggleOf(
      wrapper: Awaited<ReturnType<typeof mountPanel>>,
      id: string,
    ) {
      return wrapper.get(testId(`chat-context-section-${id}-toggle`))
    }

    function bodyOf(
      wrapper: Awaited<ReturnType<typeof mountPanel>>,
      id: string,
    ) {
      return wrapper.get(testId(`chat-context-section-${id}-body`))
    }

    function isBodyShown(
      wrapper: Awaited<ReturnType<typeof mountPanel>>,
      id: string,
    ) {
      return !(bodyOf(wrapper, id).attributes('style') ?? '')
        .includes('display: none')
    }

    it('renders each section header as a button with count and chevron',
      async () => {
        data.value = ownedData({
          inputs: manyItems(2),
          counts: { outputs: 0, inputs: 2, used: 0 },
        })

        const wrapper = await mountPanel()
        const toggle = toggleOf(wrapper, 'inputs')

        expect(toggle.element.tagName).toBe('BUTTON')
        expect(toggle.attributes('type')).toBe('button')
        expect(toggle.attributes('aria-controls'))
          .toBe(bodyOf(wrapper, 'inputs').attributes('id'))
        expect(toggle.text()).toContain('Inputs')
        expect(toggle.text()).toContain('2')
        expect(toggle.find('.iconify').classes())
          .toContain('i-lucide:chevron-right')
      })

    it('starts every section collapsed with its title and total visible',
      async () => {
        data.value = ownedData({
          outputs: manyItems(1),
          inputs: manyItems(3),
          used: manyItems(3),
          counts: { outputs: 1, inputs: 3, used: 250 },
        })

        const wrapper = await mountPanel()

        for (const id of ['outputs', 'inputs', 'used']) {
          expect(toggleOf(wrapper, id).attributes('aria-expanded'))
            .toBe('false')
          expect(isBodyShown(wrapper, id)).toBe(false)
        }

        expect(toggleOf(wrapper, 'used').text()).toContain('Used')
        expect(toggleOf(wrapper, 'used').text()).toContain('250')
      })

    it('keeps the header and actions above the sections', async () => {
      data.value = ownedData({
        inputs: manyItems(2),
        counts: { outputs: 0, inputs: 2, used: 0 },
      })

      const wrapper = await mountPanel()
      const panel = wrapper.get(testId('chat-context-panel')).element
      const header = wrapper.get(testId('chat-context-header')).element
      const sections = wrapper.get(testId('chat-context-sections')).element

      expect(panel.children[0]).toBe(header)
      expect(header.compareDocumentPosition(sections)
        & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('expands and collapses a section from its header', async () => {
      data.value = ownedData({
        inputs: manyItems(2),
        counts: { outputs: 0, inputs: 2, used: 0 },
      })

      const wrapper = await mountPanel()

      await toggleOf(wrapper, 'inputs').trigger('click')

      expect(toggleOf(wrapper, 'inputs').attributes('aria-expanded'))
        .toBe('true')
      expect(isBodyShown(wrapper, 'inputs')).toBe(true)
      expect(wrapper.findAll(
        `${testId('chat-context-section-inputs-list')} li`,
      )).toHaveLength(2)

      await toggleOf(wrapper, 'inputs').trigger('click')

      expect(toggleOf(wrapper, 'inputs').attributes('aria-expanded'))
        .toBe('false')
      expect(isBodyShown(wrapper, 'inputs')).toBe(false)
      expect(toggleOf(wrapper, 'inputs').attributes('aria-controls'))
        .toBe(bodyOf(wrapper, 'inputs').attributes('id'))
    })

    it('opens only the section that was toggled', async () => {
      data.value = ownedData({
        outputs: manyItems(1),
        inputs: manyItems(1),
        counts: { outputs: 1, inputs: 1, used: 0 },
      })

      const wrapper = await mountPanel()

      await toggleOf(wrapper, 'outputs').trigger('click')

      expect(toggleOf(wrapper, 'outputs').attributes('aria-expanded'))
        .toBe('true')
      expect(toggleOf(wrapper, 'inputs').attributes('aria-expanded'))
        .toBe('false')
    })

    it('keeps the choice for the rest of the session when reopened',
      async () => {
        data.value = ownedData({
          inputs: manyItems(2),
          counts: { outputs: 0, inputs: 2, used: 0 },
        })

        const first = await mountPanel()

        await toggleOf(first, 'inputs').trigger('click')
        first.unmount()

        const second = await mountPanel()

        expect(toggleOf(second, 'inputs').attributes('aria-expanded'))
          .toBe('true')
      })

    it('caps an open section and scrolls its list inside the cap',
      async () => {
        data.value = ownedData({
          inputs: manyItems(40),
          counts: { outputs: 0, inputs: 40, used: 0 },
        })

        const wrapper = await mountPanel()

        await toggleOf(wrapper, 'inputs').trigger('click')

        const body = bodyOf(wrapper, 'inputs')
        const list = wrapper.get(testId('chat-context-section-inputs-list'))

        expect(body.classes()).toContain('chat-context-section-body')
        expect(list.classes()).toContain('chat-context-section-list')
        expect(list.attributes('role')).toBe('list')
        expect(list.attributes('aria-label')).toBe('Inputs')
        expect(list.findAll('li')).toHaveLength(40)
        expect(list.get('li .size-7').exists()).toBe(true)
      })

    it('keeps the capped note and footer links outside the scrolled list',
      async () => {
        artifactsActive.value = true
        data.value = ownedData({
          outputs: [
            item({
              id: 'artifact:art_1',
              sectionId: 'artifacts',
              kind: 'artifact',
              title: 'Chart',
              meta: { artifactId: 'art_1', version: 1 },
            }),
          ],
          counts: { outputs: 300, inputs: 0, used: 0 },
        })

        const wrapper = await mountPanel()
        const body = bodyOf(wrapper, 'outputs')
        const list = wrapper.get(testId('chat-context-section-outputs-list'))
        const capped = body.get(testId('chat-context-section-outputs-capped'))
        const allArtifacts = body.get(testId('chat-context-all-artifacts'))

        expect(list.element.contains(capped.element)).toBe(false)
        expect(list.element.contains(allArtifacts.element)).toBe(false)
      })
  })

  describe('items', () => {
    it('shows a generated image with a thumbnail and its detail', async () => {
      data.value = ownedData({
        outputs: [
          item({
            id: 'image:file-1',
            sectionId: 'generated-images',
            kind: 'image',
            title: 'cat.png',
            meta: { url: '/files/key-2', mediaType: 'image/png' },
          }),
        ],
      })

      const wrapper = await mountPanel()
      const row = wrapper.get(testId('chat-context-item-image'))

      expect(row.find('img').attributes('src')).toBe('/files/key-2')
      expect(row.text()).toContain('cat.png')
      expect(row.text()).toContain('Generated image')
    })

    it('says "Edited image" for an image Run code made from the user\'s '
      + 'image', async () => {
      data.value = ownedData({
        outputs: [
          item({
            id: 'image:file-2',
            sectionId: 'generated-images',
            kind: 'image',
            title: 'crop.png',
            meta: {
              url: '/files/key-3?generated=1&edited=1',
              mediaType: 'image/png',
            },
          }),
        ],
      })

      const wrapper = await mountPanel()
      const row = wrapper.get(testId('chat-context-item-image'))

      expect(row.text()).toContain('Edited image')
      expect(row.text()).not.toContain('Generated image')
    })

    it('never renders an unsafe image url as a thumbnail', async () => {
      data.value = ownedData({
        outputs: [
          item({
            id: 'image:evil',
            kind: 'image',
            title: 'evil.png',
            meta: { url: 'javascript:alert(1)' },
          }),
          item({
            id: 'image:external',
            kind: 'image',
            title: 'external.png',
            meta: { url: '//evil.test/a.png' },
          }),
        ],
      })

      const wrapper = await mountPanel()

      expect(wrapper.find('img').exists()).toBe(false)
    })

    it('opens a generated image in the preview', async () => {
      data.value = ownedData({
        outputs: [
          item({
            id: 'image:file-1',
            kind: 'image',
            title: 'cat.png',
            meta: {
              url: '/files/key-2',
              downloadUrl: '/files/key-2?download=1',
            },
          }),
        ],
      })

      const wrapper = await mountPanel()

      expect(wrapper.find(testId('chat-context-image-preview')).exists())
        .toBe(false)

      await wrapper.get(testId('chat-context-item-image')).trigger('click')
      await vi.waitFor(() => {
        expect(wrapper.find(testId('chat-context-image-preview')).exists())
          .toBe(true)
      })

      const preview = wrapper.get(testId('chat-context-image-preview'))

      expect(preview.attributes('data-src')).toBe('/files/key-2')
      expect(preview.attributes('data-download-url'))
        .toBe('/files/key-2?download=1')
      expect(preview.attributes('data-filename')).toBe('cat.png')
      expect(preview.attributes('data-open')).toBe('true')
    })

    it('falls back to the image url for the download link', async () => {
      data.value = ownedData({
        outputs: [
          item({
            id: 'image:file-1',
            kind: 'image',
            title: 'cat.png',
            meta: { url: '/files/key-2', downloadUrl: 'https://evil.test/x' },
          }),
        ],
      })

      const wrapper = await mountPanel()

      await wrapper.get(testId('chat-context-item-image')).trigger('click')
      await vi.waitFor(() => {
        expect(wrapper.find(testId('chat-context-image-preview')).exists())
          .toBe(true)
      })

      expect(wrapper.get(testId('chat-context-image-preview'))
        .attributes('data-download-url')).toBe('/files/key-2')
    })

    it('does not open the preview for an unsafe image url', async () => {
      const target = document.createElement('div')

      target.setAttribute('data-message-id', 'message-1')
      target.scrollIntoView = vi.fn()
      document.body.append(target)
      data.value = ownedData({
        outputs: [
          item({
            id: 'image:evil',
            kind: 'image',
            title: 'evil.png',
            meta: { url: 'https://evil.test/a.png' },
          }),
        ],
      })

      const wrapper = await mountPanel()

      await wrapper.get(testId('chat-context-item-image')).trigger('click')

      expect(wrapper.find(testId('chat-context-image-preview')).exists())
        .toBe(false)
      expect(target.scrollIntoView).toHaveBeenCalled()
    })

    it('scrolls the chat to the message of a plain item', async () => {
      const target = document.createElement('div')
      const other = document.createElement('div')

      target.setAttribute('data-message-id', 'message-1')
      other.setAttribute('data-message-id', 'message-2')
      target.scrollIntoView = vi.fn()
      other.scrollIntoView = vi.fn()
      document.body.append(target, other)
      data.value = ownedData({ inputs: [item({ messageId: 'message-1' })] })

      const wrapper = await mountPanel()

      await wrapper.get(testId('chat-context-item-file')).trigger('click')

      expect(target.scrollIntoView).toHaveBeenCalledWith({
        behavior: 'smooth',
        block: 'start',
      })
      expect(other.scrollIntoView).not.toHaveBeenCalled()
    })

    it('keeps the panel open on desktop after scrolling', async () => {
      const target = document.createElement('div')

      target.setAttribute('data-message-id', 'message-1')
      target.scrollIntoView = vi.fn()
      document.body.append(target)
      useSidePanel().open({ viewKey: 'chat-context', title: 'Chat' })
      data.value = ownedData({ inputs: [item()] })

      const wrapper = await mountPanel()

      await wrapper.get(testId('chat-context-item-file')).trigger('click')

      expect(useSidePanel().isOpen.value).toBe(true)
    })

    it('does nothing when the message is not in the page', async () => {
      useSidePanel().open({ viewKey: 'chat-context', title: 'Chat' })
      data.value = ownedData({ inputs: [item({ messageId: 'gone' })] })

      const wrapper = await mountPanel()

      await expect(
        wrapper.get(testId('chat-context-item-file')).trigger('click'),
      ).resolves.toBeUndefined()
    })

    it('closes the panel first on the sheet layout, then scrolls',
      async () => {
        const sidePanel = useSidePanel()
        const target = document.createElement('div')
        let panelOpenWhenScrolled: boolean | null = null

        layout.value = 'sheet'
        target.setAttribute('data-message-id', 'message-1')
        target.scrollIntoView = vi.fn(() => {
          panelOpenWhenScrolled = sidePanel.isOpen.value
        })
        document.body.append(target)
        sidePanel.open({ viewKey: 'chat-context', title: 'Chat' })
        data.value = ownedData({ inputs: [item()] })

        const wrapper = await mountPanel()

        await wrapper.get(testId('chat-context-item-file')).trigger('click')
        await vi.waitFor(() => {
          expect(target.scrollIntoView).toHaveBeenCalled()
        })

        expect(panelOpenWhenScrolled).toBe(false)
        expect(sidePanel.isOpen.value).toBe(false)
      })

    it('opens a web source as an external link with safe rel', async () => {
      data.value = ownedData({
        used: [
          item({
            id: 'source:https://example.com/a',
            sectionId: 'web-sources',
            kind: 'web-source',
            title: 'Article A',
            href: 'https://example.com/a',
            meta: { domain: 'example.com' },
          }),
        ],
      })

      const wrapper = await mountPanel()
      const link = wrapper.get(testId('chat-context-item-web-source'))

      expect(link.element.tagName).toBe('A')
      expect(link.attributes('href')).toBe('https://example.com/a')
      expect(link.attributes('target')).toBe('_blank')
      expect(link.attributes('rel')).toBe('noopener noreferrer')
      expect(link.text()).toContain('Article A')
      expect(link.text()).toContain('example.com')
    })

    it('renders items without a link as buttons', async () => {
      data.value = ownedData({ inputs: [item()] })

      const wrapper = await mountPanel()

      expect(wrapper.get(testId('chat-context-item-file')).element.tagName)
        .toBe('BUTTON')
    })

    it('words the detail line per kind', async () => {
      data.value = ownedData({
        outputs: [
          item({
            id: 'research:m1',
            kind: 'research',
            title: 'Research report',
            meta: {},
          }),
        ],
        inputs: [
          item({
            id: 'knowledge:item-1',
            kind: 'knowledge',
            title: 'Pricing sheet',
            meta: undefined,
          }),
        ],
        used: [
          item({
            id: 'web-search:web_search_brave',
            kind: 'web-search',
            title: 'Brave Search',
            meta: { count: 3 },
          }),
          item({
            id: 'web-search:web_search_exa',
            kind: 'web-search',
            title: 'Exa search',
            meta: { count: 1 },
          }),
          item({
            id: 'memory:call-1',
            kind: 'memory',
            title: 'Likes cats',
            meta: { action: 'Saved' },
          }),
          item({
            id: 'chat-search:call-2',
            kind: 'chat-search',
            title: 'wedding plans',
            meta: { action: 'Searched chats' },
          }),
        ],
      })

      const wrapper = await mountPanel()
      const text = (id: string) => {
        return wrapper.get(testId(id)).text()
      }

      expect(text('chat-context-section-outputs')).toContain('Deep research')
      expect(text('chat-context-section-inputs'))
        .toContain('Project knowledge')

      const used = text('chat-context-section-used')

      expect(used).toContain('Used in 3 answers')
      expect(used).toContain('Used in 1 answer')
      expect(used).toContain('Saved')
      expect(used).toContain('Searched chats')
    })
  })

  describe('artifacts', () => {
    function artifactItem(meta: ChatContextItem['meta'] = {}) {
      return item({
        id: 'artifact:art_1',
        sectionId: 'artifacts',
        kind: 'artifact',
        title: 'Landing page',
        meta: {
          artifactId: 'art_1',
          artifactKind: 'html',
          version: 2,
          latestVersion: 3,
          ...meta,
        },
      })
    }

    it('lists an artifact under Outputs with its kind and version',
      async () => {
        data.value = ownedData({
          outputs: [artifactItem()],
          counts: { outputs: 1, inputs: 0, used: 0 },
        })

        const wrapper = await mountPanel()
        const row = wrapper.get(testId('chat-context-item-artifact'))

        expect(row.text()).toContain('Landing page')
        expect(row.text()).toContain('HTML · v2')
      })

    it('pushes the owner detail on top so Back returns to the context',
      async () => {
        useSidePanel().open({
          viewKey: 'chat-context',
          title: 'Chat',
          mode: 'context',
        })
        data.value = ownedData({ outputs: [artifactItem()] })

        const wrapper = await mountPanel()

        await wrapper.get(testId('chat-context-item-artifact')).trigger('click')

        expect(useSidePanel().stack.value.map(view => view.viewKey))
          .toEqual(['chat-context', 'artifact:art_1'])
        expect(useArtifactPanel().state.value).toMatchObject({
          artifactId: 'art_1',
          version: 3,
          source: 'owner',
        })

        useSidePanel().back()

        expect(useSidePanel().viewKey.value).toBe('chat-context')
      })

    it('links to the library from Outputs when artifacts are available',
      async () => {
        artifactsActive.value = true
        useSidePanel().open({
          viewKey: 'chat-context',
          title: 'Chat',
          mode: 'context',
        })
        data.value = ownedData({ outputs: [artifactItem()] })

        const wrapper = await mountPanel()
        const link = wrapper.get(testId('chat-context-all-artifacts'))

        expect(link.text()).toContain('All artifacts')
        expect(link.attributes('href')).toBe('/chats/artifacts')
        expect(link.classes()).toContain('min-h-11')
        expect(link.element.parentElement?.classList.contains('border-t'))
          .toBe(true)

        await link.trigger('click')

        expect(useSidePanel().isOpen.value).toBe(false)
      })

    it('hides the library link without the feature, without an artifact '
      + 'output and on a shared chat', async () => {
      data.value = ownedData({ outputs: [artifactItem()] })

      const withoutFeature = await mountPanel()

      expect(withoutFeature.find(testId('chat-context-all-artifacts')).exists())
        .toBe(false)

      artifactsActive.value = true
      data.value = ownedData({ outputs: [item()] })

      const withoutArtifact = await mountPanel()

      expect(withoutArtifact.find(testId('chat-context-all-artifacts')).exists())
        .toBe(false)

      routeSlug.value = 'share-slug'
      data.value = sharedData({ outputs: [artifactItem()] })

      const shared = await mountPanel()

      expect(shared.find(testId('chat-context-all-artifacts')).exists())
        .toBe(false)
    })

    it('opens the referenced version on a shared chat', async () => {
      routeSlug.value = 'share-slug'
      data.value = sharedData({
        outputs: [artifactItem({ latestVersion: 2 })],
      })

      const wrapper = await mountPanel()

      await wrapper.get(testId('chat-context-item-artifact')).trigger('click')

      expect(useArtifactPanel().state.value).toMatchObject({
        artifactId: 'art_1',
        version: 2,
        source: 'shared',
        shareSlug: 'share-slug',
      })
    })
  })

  describe('documents', () => {
    function documentItem(meta: ChatContextItem['meta'] = {}) {
      return item({
        id: 'document:doc_1',
        sectionId: 'documents',
        kind: 'document',
        title: 'Quarterly plan',
        meta: { documentId: 'doc_1', documentFormat: 'docx', ...meta },
      })
    }

    it('lists a document under Outputs with its format', async () => {
      data.value = ownedData({ outputs: [documentItem()] })

      const wrapper = await mountPanel()
      const row = wrapper.get(testId('chat-context-item-document'))

      expect(row.text()).toContain('Quarterly plan')
      expect(row.text()).toContain('Document · DOCX')
    })

    it('pushes the preview on top so Back returns to the context',
      async () => {
        useSidePanel().open({
          viewKey: 'chat-context',
          title: 'Chat',
          mode: 'context',
        })
        data.value = ownedData({ outputs: [documentItem()] })

        const wrapper = await mountPanel()

        await wrapper.get(testId('chat-context-item-document'))
          .trigger('click')

        const view = useSidePanel().currentView.value

        expect(useSidePanel().stack.value.map(entry => entry.viewKey))
          .toEqual(['chat-context', 'document:doc_1'])
        expect(view?.title).toBe('Quarterly plan')
        expect(view?.props).toEqual({
          documentId: 'doc_1',
          format: 'docx',
          title: 'Quarterly plan',
        })

        useSidePanel().back()

        expect(useSidePanel().viewKey.value).toBe('chat-context')
      })

    it('does not open the preview when the document id is missing',
      async () => {
        useSidePanel().open({
          viewKey: 'chat-context',
          title: 'Chat',
          mode: 'context',
        })
        data.value = ownedData({
          outputs: [documentItem({ documentId: undefined })],
        })

        const wrapper = await mountPanel()

        await wrapper.get(testId('chat-context-item-document'))
          .trigger('click')

        expect(useSidePanel().viewKey.value).toBe('chat-context')
      })

    it('opens a Run code PDF in the file preview by its url (BES-568)',
      async () => {
        useSidePanel().open({
          viewKey: 'chat-context',
          title: 'Chat',
          mode: 'context',
        })
        data.value = ownedData({
          outputs: [item({
            id: 'file:/files/k-guide.pdf',
            sectionId: 'generated-files',
            kind: 'document',
            title: 'guide.pdf',
            meta: {
              url: '/files/k-guide.pdf',
              downloadUrl: '/files/k-guide.pdf',
              mediaType: 'application/pdf',
              documentFormat: 'pdf',
            },
          })],
        })

        const wrapper = await mountPanel()

        await wrapper.get(testId('chat-context-item-document'))
          .trigger('click')

        const view = useSidePanel().currentView.value

        expect(useSidePanel().stack.value.map(entry => entry.viewKey))
          .toEqual(['chat-context', 'office-output:k-guide.pdf'])
        expect(view?.props).toMatchObject({
          file: {
            filename: 'guide.pdf',
            format: 'pdf',
            links: {
              storageKey: 'k-guide.pdf',
              openUrl: '/files/k-guide.pdf',
            },
          },
        })
      })
    it('opens only a PDF from the Outputs of a shared chat', async () => {
      useSidePanel().open({
        viewKey: 'chat-context',
        title: 'Chat',
        mode: 'context',
      })
      data.value = sharedData({
        outputs: [item({
          id: 'file:/files/k-plan.docx',
          sectionId: 'generated-files',
          kind: 'document',
          title: 'plan.docx',
          meta: {
            url: '/files/k-plan.docx',
            mediaType: 'application/vnd.openxmlformats-officedocument'
              + '.wordprocessingml.document',
            documentFormat: 'docx',
          },
        })],
      })

      const wrapper = await mountPanel()

      await wrapper.get(testId('chat-context-item-document'))
        .trigger('click')

      expect(useSidePanel().viewKey.value).toBe('chat-context')
    })
  })

  describe('google files', () => {
    const OPEN_LINK
      = 'https://docs.google.com/document/d/abcdefghij1234567890/edit'

    function googleFileItem(meta: ChatContextItem['meta'] = {}) {
      return item({
        id: 'google-file:call_1',
        sectionId: 'google-files',
        kind: 'google-file',
        title: 'Quarterly plan',
        href: OPEN_LINK,
        meta: { fileKind: 'document', ...meta },
      })
    }

    function registerFile() {
      useGoogleFilePreview().register({
        toolCallId: 'call_1',
        title: 'Quarterly plan',
        kind: 'document',
        content: '# Plan',
        openLink: OPEN_LINK,
      })
    }

    it('lists a created file under Outputs with the product name',
      async () => {
        data.value = ownedData({ outputs: [googleFileItem()] })

        const wrapper = await mountPanel()
        const row = wrapper.get(testId('chat-context-item-google-file'))

        expect(row.text()).toContain('Quarterly plan')
        expect(row.text()).toContain('Google Docs')
        expect(row.element.tagName).toBe('BUTTON')
        expect(row.find('[class*="i-google-brand"]').exists()).toBe(true)
      })

    it('names Google Sheets and Google Drive for the other kinds',
      async () => {
        data.value = ownedData({
          outputs: [
            googleFileItem({ fileKind: 'spreadsheet' }),
            { ...googleFileItem({ fileKind: 'text' }), id: 'google-file:2' },
          ],
        })

        const wrapper = await mountPanel()
        const rows = wrapper.findAll(testId('chat-context-item-google-file'))

        expect(rows[0]?.text()).toContain('Google Sheets')
        expect(rows[1]?.text()).toContain('Google Drive')
      })

    it('pushes the preview on top so Back returns to the context',
      async () => {
        useSidePanel().open({
          viewKey: 'chat-context',
          title: 'Chat',
          mode: 'context',
        })
        registerFile()
        data.value = ownedData({ outputs: [googleFileItem()] })

        const wrapper = await mountPanel()

        await wrapper.get(testId('chat-context-item-google-file'))
          .trigger('click')

        const view = useSidePanel().currentView.value

        expect(useSidePanel().stack.value.map(entry => entry.viewKey))
          .toEqual(['chat-context', 'google-file:call_1'])
        expect(view?.title).toBe('Quarterly plan')
        expect(view?.props).toEqual({
          toolCallId: 'call_1',
          title: 'Quarterly plan',
          kind: 'document',
          content: '# Plan',
          openLink: OPEN_LINK,
        })

        useSidePanel().back()

        expect(useSidePanel().viewKey.value).toBe('chat-context')
      })

    it('leaves the panel on Context when the file is not registered',
      async () => {
        useSidePanel().open({
          viewKey: 'chat-context',
          title: 'Chat',
          mode: 'context',
        })
        useGoogleFilePreview().unregister('call_1')
        data.value = ownedData({ outputs: [googleFileItem()] })

        const wrapper = await mountPanel()

        await wrapper.get(testId('chat-context-item-google-file'))
          .trigger('click')

        expect(useSidePanel().viewKey.value).toBe('chat-context')
      })
  })

  describe('Manage connectors link', () => {
    function connectorItem(tool: string, connectorId?: string) {
      return item({
        id: `connector:linear:${tool}`,
        sectionId: 'connectors',
        kind: 'connector',
        title: 'Linear',
        meta: {
          tool,
          outcome: 'ok',
          ...(connectorId ? { connectorId } : {}),
        },
      })
    }

    it('opens the one connector the chat used on the Connectors page',
      async () => {
        artifactsActive.value = true
        data.value = ownedData({
          used: [
            connectorItem('search_issues', 'conn1'),
            connectorItem('get_issue', 'conn1'),
          ],
          counts: { outputs: 0, inputs: 0, used: 2 },
        })

        const wrapper = await mountPanel()
        const link = wrapper.get(testId('chat-context-manage-connectors'))

        expect(link.attributes('href'))
          .toBe('/chats/connectors?connector=conn1')
      })

    it('links the page itself when the chat used several connectors',
      async () => {
        artifactsActive.value = true
        data.value = ownedData({
          used: [
            connectorItem('search_issues', 'conn1'),
            connectorItem('search_pages', 'conn2'),
          ],
          counts: { outputs: 0, inputs: 0, used: 2 },
        })

        const wrapper = await mountPanel()

        expect(wrapper.get(testId('chat-context-manage-connectors'))
          .attributes('href')).toBe('/chats/connectors')
      })
  })
})
