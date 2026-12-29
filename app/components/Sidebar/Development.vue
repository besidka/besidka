<template>
  <LazySidebarSubmenu>
    <template #trigger>
      <UiButton
        ghost
        icon-name="lucide:ellipsis"
        :icon-only="true"
        title="More Features"
        :tooltip="null"
        circle
        tag="summary"
        data-testid="sidebar-more-features"
      />
    </template>
    <SidebarMenuItem
      v-for="page in pages"
      :key="page.id"
      :to="page.to"
      :label="page.label"
      :icon="page.icon"
      :data-testid="`sidebar-${page.id}`"
    />
    <template #footer>
      <SidebarMenuItem
        v-if="isChatPage"
        compact
        to="/"
        label="Home"
        icon="lucide:home"
        data-testid="sidebar-home"
      />
      <SidebarMenuItem
        v-if="showPinToggle"
        compact
        keep-open
        :label="sidebarPinned ? 'Unpin' : 'Pin'"
        :icon="sidebarPinned ? 'lucide:pin-off' : 'lucide:pin'"
        :hint="sidebarPinned ? 'Unpin sidebar' : 'Pin sidebar'"
        data-testid="sidebar-pin"
        @click="setSidebarPinned(!sidebarPinned)"
      />
      <SidebarMenuItem
        compact
        label="Cookie settings"
        icon="lucide:cookie"
        data-testid="cookies-trigger-menu"
        @click="ui.expand()"
      />
      <SidebarMenuItem
        v-if="canSendFeedback"
        compact
        label="Feedback"
        icon="lucide:message-square-heart"
        data-testid="sidebar-feedback"
        @click="openFeedback"
      />
    </template>
  </LazySidebarSubmenu>
</template>

<script setup lang="ts">
import type { AppPage } from '~/composables/app-pages'

const ui = useCookieConsentUi()
const { sidebarPinned, setSidebarPinned } = useUserSetting()
const { showPinToggle } = useSidebarPinToggle()
const { loggedIn } = useAuth()
const { isChatPage } = useChatRoute()
const { libraryPages, adminPages } = useAppPages()
const feedbackFeature = useFeature('feedback')
const feedbackModal = useFeedbackModal()

const pages = computed<AppPage[]>(() => {
  return [...libraryPages.value, ...adminPages.value.slice(0, 1)]
})

const canSendFeedback = computed<boolean>(() => {
  return loggedIn.value && feedbackFeature.value.enabled
})

async function openFeedback(event: MouseEvent): Promise<void> {
  const trigger = (event.target as HTMLElement | null)
    ?.closest('details')
    ?.querySelector<HTMLElement>(':scope > summary')

  await feedbackModal.open({ channel: 'sidebar', returnFocusTo: trigger })
}
</script>
