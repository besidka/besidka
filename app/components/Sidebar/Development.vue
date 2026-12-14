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
    <UiButton
      v-if="showPinToggle"
      ghost
      circle
      :icon-only="true"
      :icon-name="sidebarPinned ? 'lucide:pin-off' : 'lucide:pin'"
      :title="sidebarPinned ? 'Unpin sidebar' : 'Pin sidebar'"
      tooltip-position="bottom"
      @click="setSidebarPinned(!sidebarPinned)"
    />
    <UiButton
      v-if="isChatLayout"
      ghost
      icon-name="lucide:cookie"
      :icon-only="true"
      title="Cookie settings"
      circle
      tooltip-position="bottom"
      data-testid="cookies-trigger-menu"
      @click="openCookieSettings"
    />
    <UiButton
      v-if="canSendFeedback"
      ghost
      icon-name="lucide:message-square-heart"
      :icon-only="true"
      title="Send feedback"
      circle
      tooltip-position="bottom"
      data-testid="sidebar-feedback"
      @click="openFeedback"
    />
  </LazySidebarSubmenu>
</template>

<script setup lang="ts">
const layout = useLayout()
const ui = useCookieConsentUi()
const { sidebarPinned, setSidebarPinned } = useUserSetting()
const { showPinToggle } = useSidebarPinToggle()
const { loggedIn } = useAuth()
const feedbackFeature = useFeature('feedback')
const feedbackModal = useFeedbackModal()

const canSendFeedback = computed<boolean>(() => {
  return loggedIn.value && feedbackFeature.value.enabled
})

const isChatLayout = computed<boolean>(() => {
  return layout.value === 'chat'
})

function openCookieSettings(event: MouseEvent): void {
  closeMenu(event)
  ui.expand()
}

function closeMenu(event: MouseEvent): void {
  const details = (event.target as HTMLElement | null)?.closest('details')

  if (details) {
    details.open = false
  }
}

async function openFeedback(event: MouseEvent): Promise<void> {
  const trigger = (event.target as HTMLElement | null)
    ?.closest('details')
    ?.querySelector<HTMLElement>(':scope > summary')

  closeMenu(event)
  await feedbackModal.open({ channel: 'sidebar', returnFocusTo: trigger })
}
</script>
