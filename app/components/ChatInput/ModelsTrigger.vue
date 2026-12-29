<template>
  <div
    ref="root"
    class="relative"
  >
    <button
      ref="trigger"
      type="button"
      aria-label="Select model"
      data-testid="current-model-trigger"
      class="btn btn-ghost btn-sm rounded-full hitslop [--size:calc(var(--size-field)_*_6)] transition-colors duration-200 max-xxs:max-w-40"
      :class="{ 'btn-active': isOpen }"
      :aria-haspopup="isPopoverLayout ? 'listbox' : 'dialog'"
      :aria-expanded="isOpen"
      :aria-controls="panelId"
      @click="toggle"
    >
      <ProviderIcon
        v-if="selectedIconProviderId && !hasNoModel"
        :provider-id="selectedIconProviderId"
        class="!size-4 text-base-content/40"
      />
      <span class="block truncate text-left min-w-0">
        {{ hasNoModel ? emptyLabel : selectedModelName }}
      </span>
      <Icon
        name="lucide:chevron-down"
        size="14"
        :class="{ 'scale-y-[-1]': isOpen }"
      />
    </button>
    <ClientOnly>
      <Transition
        v-if="isPopoverLayout"
        enter-active-class="transition-[opacity,scale] duration-200 ease-[cubic-bezier(0.4,0,0.2,1)] origin-bottom"
        leave-active-class="transition-[opacity,scale] duration-200 ease-[cubic-bezier(0.4,0,0.2,1)] origin-bottom"
        enter-from-class="opacity-0 scale-95"
        leave-to-class="opacity-0 scale-95"
        @after-leave="resetTransientState"
      >
        <div
          v-if="hasOpened"
          v-show="isOpen"
          :id="panelId"
          data-testid="models-picker-panel"
          class="absolute bottom-full left-0 z-50 mb-2 w-[min(32rem,calc(100vw-4rem))] [--models-popover-height:max(60dvh,min(24rem,calc(100dvh_-_5rem_-_var(--sab))))]"
        >
          <ChatInputModelsTriggerPanel
            v-if="isPanelMounted"
            ref="panel"
            :is-open="isOpen"
            :selected-model-id="selectedModelId"
            :selected-gateway-id="selectedGatewayId"
            voice-input
            :open-in-voice="isVoiceOpenRequested"
            @select="onSelect"
            @close="onClose"
          />
          <ChatInputModelsTriggerSkeleton v-else />
        </div>
      </Transition>
      <dialog
        v-else
        :id="panelId"
        ref="sheet"
        class="js-models-picker-sheet modal modal-bottom"
        :aria-labelledby="headingId"
        data-testid="models-picker-panel"
        @cancel="onSheetCancel"
        @close="onSheetClose"
      >
        <div
          ref="sheetBox"
          tabindex="-1"
          autofocus
          data-testid="models-picker-sheet-box"
          class="modal-box flex flex-col h-[85dvh] p-0 overflow-hidden rounded-t-box rounded-b-none outline-none [--models-sheet-bottom-padding:var(--sheet-bottom-padding)]"
          :style="sheetBoxStyle"
        >
          <div class="shrink-0 px-3 pt-2">
            <div class="w-9 h-1 mx-auto mb-2 rounded-full bg-base-300" />
            <div class="flex items-center justify-between gap-2 px-1 pb-0.5">
              <h2
                :id="headingId"
                class="text-base font-bold"
              >
                Models
              </h2>
              <button
                type="button"
                class="btn btn-sm btn-circle btn-ghost btn-ghost-legacy hitslop"
                aria-label="Close models"
                data-testid="models-picker-close"
                @click="closeAndRestoreFocus"
              >
                <Icon
                  name="lucide:x"
                  size="18"
                />
              </button>
            </div>
          </div>
          <ChatInputModelsTriggerPanel
            v-if="isPanelMounted"
            v-show="isSheetContentShown"
            ref="panel"
            layout="sheet"
            :is-open="isOpen"
            :selected-model-id="selectedModelId"
            :selected-gateway-id="selectedGatewayId"
            voice-input
            :open-in-voice="isVoiceOpenRequested"
            @select="onSelect"
            @close="onClose"
          />
          <ChatInputModelsTriggerSkeleton
            v-if="!isSheetContentShown"
            layout="sheet"
          />
        </div>
        <form
          method="dialog"
          class="modal-backdrop"
        >
          <button
            aria-label="Close models"
            data-testid="models-picker-backdrop"
          >
            close
          </button>
        </form>
      </dialog>
    </ClientOnly>
  </div>
</template>

<script setup lang="ts">
import type { StyleValue } from 'vue'
import type { GatewayId } from '#shared/types/gateways.d'
import { enabledGateways } from '#shared/utils/provider-meta'

interface PanelHandle {
  prepareOpen: (options?: { voice?: boolean }) => Promise<void>
  resetTransientState: () => void
  handleEscape: () => boolean
}

const SHEET_KEYBOARD_BOTTOM_PADDING = '0.375rem'

const { selection } = useUserModel()
const {
  name: selectedModelName,
  iconProviderId: selectedIconProviderId,
} = useSelectedModelInfo()
const { modelLimits, isGatewayAllowed, isModelAllowed } = useSpacePolicy()
const { savedKeyProviderIds, hasKeyForProvider } = useUserKeys()
const { shownFreeModels } = useFreeAccess()

const hasOpened = shallowRef<boolean>(false)
const isOpen = shallowRef<boolean>(false)
const isPanelMounted = shallowRef<boolean>(false)
const isSheetContentShown = shallowRef<boolean>(false)
const isVoiceOpenRequested = shallowRef<boolean>(false)
const root = useTemplateRef<HTMLDivElement>('root')
const trigger = useTemplateRef<HTMLButtonElement>('trigger')
const panel = useTemplateRef<PanelHandle>('panel')
const sheet = useTemplateRef<HTMLDialogElement>('sheet')
const sheetBox = useTemplateRef<HTMLDivElement>('sheetBox')
const panelId = useId()
const headingId = useId()
const isPopoverLayout = useMediaQuery('(min-width: 48rem)')
const openPopover = useState<'models' | 'tools' | null>(
  'chat-input:open-popover',
  () => null,
)
const { isKeyboardOpen } = useVisualViewportInset()

/**
 * The organization left no model that could stand in for the saved one. Before
 * the keys load it is not known yet, because that model needs them.
 */
const hasNoModel = computed<boolean>(() => {
  return modelLimits.value !== null
    && Boolean(savedKeyProviderIds.value)
    && !isModelAllowed(selection.value)
})

function hasFreeModels(gatewayId: GatewayId): boolean {
  return shownFreeModels.value.some((model) => {
    return model.gatewayId === gatewayId
  })
}

/** A gateway is never a default, so its models wait for a choice. */
const emptyLabel = computed<string>(() => {
  const hasGateway = enabledGateways.some((gatewayId) => {
    return isGatewayAllowed(gatewayId)
      && (hasKeyForProvider(gatewayId) || hasFreeModels(gatewayId))
  })

  return hasGateway ? 'Choose a model' : 'No models'
})

const selectedModelId = computed<string>(() => {
  return selection.value.modelId
})

const selectedGatewayId = computed<GatewayId | null>(() => {
  const current = selection.value

  return current.source === 'gateway' ? current.gatewayId : null
})

/**
 * The global dialog rule in `main.css` lifts the sheet above the on-screen
 * keyboard and caps its height to what stays visible, so only the safe-area
 * padding under the gateway row is dropped here while the keyboard is up.
 */
const sheetBoxStyle = computed<StyleValue>(() => {
  if (!isOpen.value || !isKeyboardOpen.value) {
    return {}
  }

  return {
    '--models-sheet-bottom-padding': SHEET_KEYBOARD_BOTTOM_PADDING,
  }
})

function resetTransientState() {
  panel.value?.resetTransientState()
}

function close() {
  isOpen.value = false
  isVoiceOpenRequested.value = false

  if (openPopover.value === 'models') {
    openPopover.value = null
  }

  if (sheet.value?.open) {
    sheet.value.close()
  }
}

function closeAndRestoreFocus() {
  close()
  trigger.value?.focus()
}

/**
 * iOS WebKit ignores the box's `autofocus` when `showModal()` picks the
 * initial focus and takes the first link or text field instead, which opens
 * the keyboard over the list. The panel is therefore hidden (`display: none`)
 * while the dialog opens, so the dialog holds only the header and the
 * skeleton, and the box takes focus explicitly. Hidden content also keeps
 * `showModal()` from restyling the whole model list before the first frame.
 */
function showSheet(dialog: HTMLDialogElement) {
  dialog.showModal()
  sheetBox.value?.focus({ preventScroll: true })
}

/**
 * Resolves after the next frame has painted: a callback in one animation
 * frame still runs before that frame paints, so the second one is needed.
 */
function waitForPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        resolve()
      })
    })
  })
}

/**
 * The list is the expensive part of the picker (every model row, its badges
 * and icons). It renders only after the open popover or sheet has painted
 * with a skeleton, so the tap answers in the next frame on a slow phone
 * too. A panel that is already mounted is prepared in the same tick it is
 * shown, so no frame renders stale search or filter state; a new panel
 * prepares itself from setup, because it mounts already open.
 */
async function revealPanel() {
  await waitForPaint()

  if (!isOpen.value) {
    return
  }

  const mountedPanel = panel.value

  isPanelMounted.value = true
  isSheetContentShown.value = true
  mountedPanel?.prepareOpen({ voice: isVoiceOpenRequested.value })
}

/**
 * The popover keeps its mounted panel between opens and only shows a
 * skeleton until the first one has rendered. The sheet hides its panel on
 * every open until the dialog is shown, see `showSheet()`.
 */
async function toggle() {
  if (isOpen.value) {
    close()

    return
  }

  hasOpened.value = true
  isOpen.value = true
  openPopover.value = 'models'

  if (isPopoverLayout.value) {
    if (isPanelMounted.value) {
      panel.value?.prepareOpen({ voice: isVoiceOpenRequested.value })

      return
    }

    await revealPanel()

    return
  }

  isSheetContentShown.value = false
  await nextTick()

  if (!isOpen.value || !sheet.value || sheet.value.open) {
    return
  }

  showSheet(sheet.value)
  await revealPanel()
}

/**
 * Escape and the Android back gesture both reach the sheet as `cancel`. The
 * panel unwinds an open detail, the inline filters or a search first; only
 * when it has nothing left, or while it is still hidden behind the skeleton,
 * does the native close run. Chrome makes a repeated `cancel` without new
 * user activation uncancelable, so the sheet can never trap the back gesture.
 */
function onSheetCancel(event: Event) {
  if (!isSheetContentShown.value || !panel.value?.handleEscape()) {
    return
  }

  event.preventDefault()
}

function onSheetClose() {
  if (!isOpen.value) {
    return
  }

  closeAndRestoreFocus()
}

const nuxtApp = useNuxtApp()

nuxtApp.hook('chat-input:open-model-picker', async (options) => {
  if (isOpen.value) {
    return
  }

  isVoiceOpenRequested.value = options?.voice ?? false
  await toggle()
})

watch(openPopover, (current) => {
  if (current !== 'models' && isOpen.value) {
    close()
  }
})

/**
 * The popover and the sheet hold separate panel instances, so after a layout
 * switch the next open mounts a new panel and shows the skeleton first again.
 */
watch(isPopoverLayout, () => {
  close()
  isPanelMounted.value = false
})

function onSelect({ modelId, gatewayId }: {
  modelId: string
  gatewayId: GatewayId | null
}) {
  selection.value = gatewayId
    ? { source: 'gateway', gatewayId, modelId }
    : { source: 'provider', modelId }
  requestPersistence()
  closeAndRestoreFocus()
}

function onClose({ restoreFocus }: { restoreFocus: boolean }) {
  if (restoreFocus) {
    closeAndRestoreFocus()

    return
  }

  close()
}

onClickOutside(root, () => {
  if (!isOpen.value || !isPopoverLayout.value) {
    return
  }

  close()
})
</script>
