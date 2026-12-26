<template>
  <Teleport to="body">
    <dialog
      ref="modal"
      class="js-quick-settings-modal modal modal-bottom md:modal-middle"
      :aria-labelledby="headingId"
      data-testid="quick-settings-modal"
      @close="onDialogClose"
    >
      <div
        ref="panel"
        tabindex="-1"
        class="modal-box flex flex-col max-h-[85dvh] p-0 md:max-w-md max-md:rounded-b-none outline-none"
      >
        <div class="shrink-0 flex items-center justify-between gap-2 px-4 pt-3 pb-1">
          <h2
            :id="headingId"
            class="text-base font-bold"
          >
            Quick settings
          </h2>
          <button
            type="button"
            class="btn btn-sm btn-circle btn-ghost btn-ghost-legacy hitslop"
            aria-label="Close quick settings"
            data-testid="quick-settings-close"
            @click="close"
          >
            <Icon
              name="lucide:x"
              size="18"
            />
          </button>
        </div>
        <div
          ref="body"
          class="js-tools-content flex flex-col gap-0.5 min-h-0 overflow-y-auto overscroll-contain px-2 md:px-1.5 pb-[var(--sheet-bottom-padding)] md:pb-1.5 scroll-pt-2 scroll-pb-[var(--sheet-bottom-padding)]"
          data-testid="quick-settings-body"
        >
          <ChatInputToolsMenuSection
            id="steps"
            title="Steps"
            :icon="STEPS_SECTION_ICON"
            :is-highlighted="highlightedSection === 'steps'"
          >
            <ChatInputToolsMenuStepsSection />
          </ChatInputToolsMenuSection>
          <template v-if="isImageUploadsVisible">
            <div class="h-px mx-2 my-1 bg-base-content/10" />
            <ChatInputToolsMenuSection
              id="image-uploads"
              title="Image uploads"
              icon="lucide:image-up"
              :is-highlighted="highlightedSection === 'image-uploads'"
            >
              <SettingsImageUploads
                inset
                :preferences="preferences"
                :can-transform="canTransform"
                :disabled="!isSettingsLoaded"
              />
            </ChatInputToolsMenuSection>
          </template>
          <template v-if="isVoiceVisible">
            <div class="h-px mx-2 my-1 bg-base-content/10" />
            <ChatInputToolsMenuSection
              id="voice-input"
              :title="isVoiceChatVisible || isReadAloudVisible
                ? 'Voice'
                : 'Voice input'"
              icon="lucide:mic"
              :is-highlighted="highlightedSection === 'voice-input'"
            >
              <SettingsVoiceInput
                v-if="isVoiceInputVisible"
                inset
                :disabled="!isSettingsLoaded"
              />
              <SettingsVoiceChat
                v-if="isVoiceChatVisible"
                inset
                :disabled="!isSettingsLoaded"
              />
              <SettingsReadAloud
                v-if="isReadAloudVisible"
                inset
                :disabled="!isSettingsLoaded"
              />
            </ChatInputToolsMenuSection>
          </template>
          <div class="h-px mx-2 my-1 bg-base-content/10" />
          <button
            type="button"
            class="flex items-center justify-between gap-2 min-h-9 pointer-coarse:min-h-12 px-2 rounded-box text-sm text-accent hover:bg-base-content/5 focus-visible:outline-2 focus-visible:outline-accent"
            data-testid="quick-settings-chat-tool-permissions"
            @click="openChatToolPermissionsPanel"
          >
            Chat tool permissions
            <Icon
              name="lucide:arrow-right"
              size="16"
            />
          </button>
          <NuxtLink
            to="/profile/preferences"
            class="flex items-center justify-between gap-2 min-h-9 pointer-coarse:min-h-12 px-2 rounded-box text-sm text-accent hover:bg-base-content/5 focus-visible:outline-2 focus-visible:outline-accent"
            data-testid="quick-settings-all-preferences"
            @click="close"
          >
            All preferences
            <Icon
              name="lucide:arrow-right"
              size="16"
            />
          </NuxtLink>
        </div>
      </div>
      <form
        method="dialog"
        class="modal-backdrop"
      >
        <button aria-label="Close quick settings">
          close
        </button>
      </form>
    </dialog>
  </Teleport>
</template>

<script setup lang="ts">
import type { QuickSettingsSection } from '~/composables/quick-settings-modal'
import { VOICE_INPUT_FEATURE_KEY } from '#shared/utils/voice-input'

const HIGHLIGHT_DURATION_MS = 1200
const FOCUSABLE_SELECTOR = [
  'input:not(:disabled)',
  'button:not(:disabled):not([aria-controls])',
  'a[href]',
].join(', ')

const modal = useTemplateRef<HTMLDialogElement>('modal')
const panel = useTemplateRef<HTMLDivElement>('panel')
const body = useTemplateRef<HTMLDivElement>('body')
const headingId = useId()

const {
  isOpen,
  section,
  close,
  takeReturnFocusTarget,
} = useQuickSettingsModal()
const {
  isAvailable: isImageUploadsVisible,
  canTransform,
  preferences,
  isSettingsLoaded,
  loadPolicy,
} = useImageUploadFormat()
const voiceInputFeature = useFeature(VOICE_INPUT_FEATURE_KEY)
const { hasVoiceKey } = useVoiceInputKeys()
const isVoiceInputVisible = computed<boolean>(() => {
  return voiceInputFeature.value.active && hasVoiceKey.value
})
const { isAvailable: isVoiceChatAvailable, hasVoiceChatKey } = useVoiceCall()
const isVoiceChatVisible = computed<boolean>(() => {
  return isVoiceChatAvailable.value && hasVoiceChatKey.value
})
const { isAvailable: isReadAloudVisible } = useReadAloud()
const isVoiceVisible = computed<boolean>(() => {
  return isVoiceInputVisible.value
    || isVoiceChatVisible.value
    || isReadAloudVisible.value
})
const highlightedSection = shallowRef<QuickSettingsSection | null>(null)
const lastInteraction = shallowRef<'keyboard' | 'pointer'>('keyboard')
let highlightTimer: ReturnType<typeof setTimeout> | null = null
const { open: openChatToolPermissions } = useChatToolPermissionsPanel()

provideRevealGuardRoot()

useEventListener(document, 'pointerdown', () => {
  lastInteraction.value = 'pointer'
}, { capture: true, passive: true })
useEventListener(document, 'keydown', () => {
  lastInteraction.value = 'keyboard'
}, { capture: true, passive: true })

function highlight(target: QuickSettingsSection) {
  if (highlightTimer) {
    clearTimeout(highlightTimer)
  }

  highlightedSection.value = target
  highlightTimer = setTimeout(() => {
    highlightedSection.value = null
    highlightTimer = null
  }, HIGHLIGHT_DURATION_MS)
}

function focusInitial() {
  const container = body.value

  if (!container) {
    return
  }

  const target = section.value
    ? container.querySelector<HTMLElement>(
      `[data-section="${section.value}"]`,
    )
    : null

  if (target && section.value) {
    target.scrollIntoView?.({ block: 'nearest' })
    highlight(section.value)
  }

  if (lastInteraction.value === 'pointer') {
    panel.value?.focus({ preventScroll: true })

    return
  }

  const focusable = (target ?? container)
    .querySelector<HTMLElement>(FOCUSABLE_SELECTOR)

  focusable?.focus({ preventScroll: true })
}

function openChatToolPermissionsPanel() {
  close()
  openChatToolPermissions()
}

function onDialogClose() {
  if (isOpen.value) {
    close()
  }

  const returnTarget = takeReturnFocusTarget()

  if (returnTarget?.isConnected) {
    returnTarget.focus()
  }
}

watch([isOpen, modal], async ([open, dialog]) => {
  if (!dialog) {
    return
  }

  if (!open) {
    if (dialog.open) {
      dialog.close()
    }

    return
  }

  if (dialog.open) {
    return
  }

  loadPolicy()
  dialog.showModal()

  await nextTick()

  focusInitial()
}, { immediate: true, flush: 'post' })

onBeforeUnmount(() => {
  if (highlightTimer) {
    clearTimeout(highlightTimer)
  }
})
</script>
