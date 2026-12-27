<template>
  <div
    ref="sidebarRoot"
    data-testid="sidebar"
    class="side-panel-follow fixed max-sm:bottom-0 sm:top-1/2 sm:-translate-y-1/2 right-0 sm:right-4 sm:[[data-studio-active='true']_&]:!left-auto max-sm:left-0 z-50 side-panel-pill"
    :style="dockStyle"
    :data-docked="isDockedOnSeam ? 'true' : undefined"
    :class="{
      'sm:translate-x-0': visible,
      'sm:translate-x-[calc(100%_+_(var(--spacing)_*_10))]': !visible,
      'max-sm:translate-y-[calc(100%_+_(var(--spacing)_*_10))]': !visible,
      'max-sm:!translate-y-[calc(100%+var(--spacing)_*_2)]': !visibleOnScroll,
      'max-sm:translate-y-[calc(var(--spacing)_*_4_+_var(--sab))]':
        visible && isKeyboardVisible && hasSafeAreaBottom,
      'max-sm:translate-y-0': visible && !hasSafeAreaBottom,
      'max-sm:translate-y-[var(--sab)]':
        visible && !isKeyboardVisible && hasSafeAreaBottom,
      'sidebar-hoverable': isDesktop && !sidebarPinned && !isModalOpen
        && !isDockedOnSeam,
      'sidebar-hoverable--spaces': loggedIn && hasSpaces,
    }"
  >
    <div class="sidebar-clip">
      <UiBubble
        class="
          grid gap-2
          max-sm:grid-flow-col max-sm:auto-cols-fr max-sm:place-items-center
          !p-2 max-sm:!pb-[calc(var(--spacing)_*_6_+_var(--sab))]
          max-sm:!rounded-none sm:!rounded-full
        "
        :class="{ 'ring-1 ring-base-300': isDockedOnSeam }"
      >
        <UiButton
          to="/"
          ghost
          :disabled="isHomePage"
          icon-name="lucide:home"
          :icon-only="true"
          title="Go to home page"
          circle
          :tooltip="isHomePage ? null : undefined"
          tooltip-position="left"
        />
        <SidebarAuthCta />
        <template v-if="loggedIn">
          <LazySidebarNewChat />
          <LazySidebarSpace v-if="hasSpaces" />
          <UiButton
            data-testid="sidebar-search-trigger"
            ghost
            icon-name="lucide:search"
            :icon-only="true"
            title="Search"
            circle
            tooltip-position="left"
            :class="{ 'btn-active': isModalOpen }"
            @click="openSearchModal"
          />
          <SidebarChatContextButton v-if="isChatPage" />
          <LazySidebarDevelopment v-else />
        </template>
      </UiBubble>
    </div>
  </div>
</template>
<script setup lang="ts">
import type { StyleValue } from 'vue'

const route = useRoute()
const { loggedIn } = useAuth()
const { isDesktop } = useDevice()
const { visible } = useAnimateAppear()
const { hasSafeAreaBottom } = useDeviceSafeArea()
const { sidebarPinned } = useUserSetting()
const { isModalOpen, openSearchModal } = useSearchModal()
const { isChatPage } = useChatRoute()
const { hasSpaces } = useSpace()
const {
  isVisible: isSidePanelVisible,
  isFullWidth: isSidePanelFullWidth,
} = useSidePanel()
const sidePanelLayout = useSidePanelLayout()
const sidebarRoot = useTemplateRef<HTMLElement>('sidebarRoot')
const { width: sidebarWidth } = useElementSize(sidebarRoot)

const isDockedOnSeam = computed<boolean>(() => {
  return isSidePanelVisible.value
    && sidePanelLayout.value === 'docked'
    && !isSidePanelFullWidth.value
})

const dockStyle = computed<StyleValue>(() => {
  if (!isDockedOnSeam.value) {
    return {}
  }

  return {
    right: `calc(var(--side-panel-width, 0px) - ${sidebarWidth.value / 2}px)`,
  }
})

const isHomePage = computed<boolean>(() => route.fullPath === '/')

const visibleOnScroll = shallowRef<boolean>(true)

const nuxtApp = useNuxtApp()

nuxtApp.hook('chat-input:visibility-changed', (visible) => {
  visibleOnScroll.value = visible
})

nuxtApp.hook('chat:message-selected', (messageSelected) => {
  visible.value = !messageSelected
})

const isKeyboardVisible = shallowRef<boolean>(false)

nuxtApp.hook('device-keyboard:state-changed', (isOpen) => {
  isKeyboardVisible.value = isOpen
})

onBeforeUnmount(() => {
  visibleOnScroll.value = true
})
</script>
